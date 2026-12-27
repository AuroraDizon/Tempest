package main

// Handwriting to words. Windows reads by itself (read_windows.go). Where the system can't, a small
// model does it in the page (web/readmodel.js); this fetches its files, once, when the user says so.
// The writing itself is never sent anywhere.

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

// inkLine is one line of writing: strokes, each x, y, time, x, y, time, ...
type inkLine [][]float64

type part struct {
	name, url, sum string
	size           int64
}

const (
	trocr = "https://huggingface.co/Xenova/trocr-small-handwritten/resolve/02bea33ca09a70e2e2d91140a7e6e1a729606a5b/"
	ortAt = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/"
)

// Exactly these files, or none: they are checked against these fingerprints before they're used.
var parts = []part{
	{"ort.wasm.min.js", ortAt + "ort.wasm.min.js", "b8a78c408c40da65fdc8ba0846f7b2948e92a4c6d6b23cc8e4165e428ad95443", 53796},
	{"ort-wasm-simd-threaded.mjs", ortAt + "ort-wasm-simd-threaded.mjs", "30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3", 24738},
	{"ort-wasm-simd-threaded.wasm", ortAt + "ort-wasm-simd-threaded.wasm", "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d", 14848852},
	{"tokenizer.json", trocr + "tokenizer.json", "68bcb5468c854362a615f3d2ff6a5e4091a85f4c8198993ed9a30afe0b143737", 4494727},
	{"encoder.onnx", trocr + "onnx/encoder_model_quantized.onnx", "2f29edbd925f8a49c9c7d1349895f960cf09d2efdc76fe23f957048d476e0d03", 23082942},
	{"decoder.onnx", trocr + "onnx/decoder_model_quantized.onnx", "40166e4f975b3cecd24bb422db80eb06912777c8e8a56ab44f6bd771ec5df553", 40159904},
}

type Reader struct {
	dir  string
	mu   sync.Mutex // one download at a time
	got  atomic.Int64
	busy atomic.Bool
}

func partsSize() (n int64) {
	for _, p := range parts {
		n += p.size
	}
	return n
}

func (r *Reader) has(p part) bool {
	i, err := os.Stat(filepath.Join(r.dir, p.name))
	return err == nil && i.Size() == p.size
}

func (r *Reader) hasAll() bool {
	for _, p := range parts {
		if !r.has(p) {
			return false
		}
	}
	return true
}

func (r *Reader) fetch() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.busy.Store(true)
	defer r.busy.Store(false)
	r.got.Store(0)
	for _, p := range parts {
		if r.has(p) {
			r.got.Add(p.size)
			continue
		}
		if err := r.fetchOne(p); err != nil {
			return err
		}
	}
	return nil
}

type counted struct {
	io.Reader
	n *atomic.Int64
}

func (c counted) Read(b []byte) (int, error) {
	n, err := c.Reader.Read(b)
	c.n.Add(int64(n))
	return n, err
}

func (r *Reader) fetchOne(p part) error {
	if err := os.MkdirAll(r.dir, 0o700); err != nil {
		return err
	}
	res, err := (&http.Client{Timeout: 30 * time.Minute}).Get(p.url)
	if err != nil {
		return errors.New("The download didn't work. Is this computer on the internet?")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("The download didn't work (%d).", res.StatusCode)
	}
	f, err := os.CreateTemp(r.dir, "new-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), counted{io.LimitReader(res.Body, p.size+1), &r.got})
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return errors.New("The download stopped halfway. Try again.")
	}
	if hex.EncodeToString(h.Sum(nil)) != p.sum {
		return errors.New("The download wasn't what it should be, so it wasn't used.")
	}
	return os.Rename(f.Name(), filepath.Join(r.dir, p.name))
}

// ownReader: the system reads by itself. TEMPEST_READER=model tries the other way on Windows.
func ownReader(lang string) bool { return os.Getenv("TEMPEST_READER") != "model" && canRead(lang) }

func (a *App) read(w http.ResponseWriter, r *http.Request) {
	lang := r.URL.Query().Get("lang")
	switch {
	case r.URL.Path == "/_read/get" && r.Method == "POST":
		if err := a.reader.fetch(); err != nil {
			fail(w, err)
		}
	case r.URL.Path == "/_read" && r.Method == "GET":
		v := map[string]any{"state": "ready", "how": "windows"}
		if !ownReader(lang) {
			v = map[string]any{"state": "ready", "how": "model"}
			if !a.reader.hasAll() {
				v["state"], v["size"] = "get", partsSize()
				if a.reader.busy.Load() {
					v["got"] = a.reader.got.Load()
				}
			}
		}
		reply(w, v)
	case r.URL.Path == "/_read" && r.Method == "POST":
		var lines []inkLine
		if err := json.NewDecoder(io.LimitReader(r.Body, 64<<20)).Decode(&lines); err != nil {
			http.Error(w, "bad ink", 400)
			return
		}
		out, err := readLines(lang, lines)
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, out)
	default:
		http.NotFound(w, r)
	}
}

func (a *App) readerFile(w http.ResponseWriter, name string) {
	for _, p := range parts {
		if p.name == name {
			send(w, filepath.Join(a.reader.dir, name))
			return
		}
	}
	http.Error(w, "bad name", 400)
}
