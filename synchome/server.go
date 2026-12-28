// Package synchome is the home server of Solless Sync. The program Solless Sync runs it by itself;
// Tempest and Neptune carry the same package, so an ordinary Windows PC can do the job (home.go).
//
// The server holds only locked boxes: everything is encrypted on the devices, and the words that open
// it never reach it. It numbers every change, so a device can ask for what's new.
package synchome

import (
	"bufio"
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	maxItem = 1 << 30
	maxMeta = 8 << 10
	window  = 5 * time.Minute // how far a device's clock may be off; it's told the right time
)

var goodName = regexp.MustCompile(`^[0-9a-f]{32}$`)

// Item is one box: its name and what's in it mean nothing without the owner's words.
type Item struct {
	Name string `json:"n"`
	Rev  int64  `json:"rev"` // the number of the change that made it so
	Size int64  `json:"size"`
	Meta string `json:"m,omitempty"`
	Gone bool   `json:"gone,omitempty"`
}

// Space is everything that belongs to one set of words.
type Space struct {
	dir   string
	key   []byte
	mu    sync.Mutex
	items map[string]Item
	seq   int64
	log   *os.File
	more  chan struct{} // closed when something changes
}

type Server struct {
	dir, Code string
	home      bool // run by Tempest or Neptune, not by hand
	mu        sync.Mutex
	spaces    map[string]*Space

	Library string // a folder of PDFs to show, or "" for none (library.go)
	Backup  string // where backups go; "" is a folder beside the rest, on the same disk (backup.go)
	every   time.Duration
	lib     library
	stateMu sync.Mutex
	state   State
}

// Open reads the folder everything is kept in, and makes it the first time.
func Open(dir string) (*Server, error) {
	if err := os.MkdirAll(filepath.Join(dir, "spaces"), 0o700); err != nil {
		return nil, err
	}
	f := filepath.Join(dir, "server-code.txt")
	b, err := os.ReadFile(f)
	if os.IsNotExist(err) {
		b = []byte(newCode())
		err = os.WriteFile(f, b, 0o600)
	}
	if err != nil {
		return nil, err
	}
	return &Server{dir: dir, Code: strings.TrimSpace(string(b)), spaces: map[string]*Space{}}, nil
}

func (s *Server) space(id string) (*Space, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p := s.spaces[id]; p != nil {
		return p, nil
	}
	dir := filepath.Join(s.dir, "spaces", id)
	k, err := os.ReadFile(filepath.Join(dir, "key"))
	if err != nil {
		return nil, err
	}
	p, err := openSpace(dir, k)
	if err == nil {
		s.spaces[id] = p
	}
	return p, err
}

func openSpace(dir string, key []byte) (*Space, error) {
	p := &Space{dir: dir, key: key, items: map[string]Item{}, more: make(chan struct{})}
	name := filepath.Join(dir, "changes.jsonl")
	b, err := os.ReadFile(name)
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	sc := bufio.NewScanner(bytes.NewReader(b))
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		var i Item
		if json.Unmarshal(sc.Bytes(), &i) != nil || !goodName.MatchString(i.Name) {
			continue // the last line may be cut short by a power cut; its change was never confirmed
		}
		p.items[i.Name] = i
		p.seq = max(p.seq, i.Rev)
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	// start again from a short list: one line for each item
	var out bytes.Buffer
	e := json.NewEncoder(&out)
	for _, i := range p.since(0) {
		e.Encode(i)
	}
	if err := os.WriteFile(name+".new", out.Bytes(), 0o600); err != nil {
		return nil, err
	}
	if err := os.Rename(name+".new", name); err != nil {
		return nil, err
	}
	if p.log, err = os.OpenFile(name, os.O_APPEND|os.O_WRONLY, 0o600); err != nil {
		return nil, err
	}
	// boxes that no change names: left by a power cut
	es, _ := os.ReadDir(filepath.Join(dir, "items"))
	for _, f := range es {
		n, rev, _ := strings.Cut(f.Name(), ".")
		if i, ok := p.items[n]; !ok || i.Gone || rev != strconv.FormatInt(i.Rev, 10) {
			os.Remove(filepath.Join(dir, "items", f.Name()))
		}
	}
	return p, os.MkdirAll(filepath.Join(dir, "items"), 0o700)
}

func (p *Space) since(n int64) []Item {
	out := []Item{}
	for _, i := range p.items {
		if i.Rev > n {
			out = append(out, i)
		}
	}
	sort.Slice(out, func(a, b int) bool { return out[a].Rev < out[b].Rev })
	return out
}

func (p *Space) file(i Item) string {
	return filepath.Join(p.dir, "items", i.Name+"."+strconv.FormatInt(i.Rev, 10))
}

var errChanged = errors.New("changed")

// set makes a change, if the device knew the latest one. tmp is the new box, or "" to remove it.
func (p *Space) set(i Item, base int64, tmp string) (Item, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	old, had := p.items[i.Name]
	if had && !old.Gone && old.Rev != base || (!had || old.Gone) && base != 0 && base != old.Rev {
		return old, errChanged
	}
	i.Rev = p.seq + 1
	if tmp != "" {
		if err := os.Rename(tmp, p.file(i)); err != nil {
			return old, err
		}
	}
	line, _ := json.Marshal(i)
	_, err := p.log.Write(append(line, '\n'))
	if err == nil {
		err = p.log.Sync()
	}
	if err != nil {
		os.Remove(p.file(i))
		p.log.Write([]byte{'\n'}) // so a line cut short doesn't spoil the next one
		p.seq++                   // never use this number again: the line may be there after all
		return old, err
	}
	p.seq = i.Rev
	p.items[i.Name] = i
	if had && !old.Gone {
		os.Remove(p.file(old))
	}
	close(p.more)
	p.more = make(chan struct{})
	return i, nil
}

func say(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func no(w http.ResponseWriter, code int, why string) { say(w, code, map[string]string{"error": why}) }

func mac(key []byte, parts ...string) []byte {
	h := hmac.New(sha256.New, key)
	io.WriteString(h, strings.Join(parts, "\n"))
	return h.Sum(nil)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Time", strconv.FormatInt(time.Now().UnixMilli(), 10))
	if r.URL.Path == "/hello" {
		say(w, 200, map[string]any{"app": "solless-sync", "v": 1, "version": Version, "id": codeID(s.Code), "home": s.home, "time": time.Now().UnixMilli()})
		return
	}
	if r.URL.Path == "/" {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		io.WriteString(w, "Solless Sync is running. Type this address under Sync in Tempest or Neptune.\n")
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/"), "/")
	if len(parts) >= 2 && parts[0] == "v1" && parts[1] == "apps" {
		s.serveApps(w, r, parts[2:])
		return
	}
	if len(parts) < 3 || parts[0] != "v1" || !goodName.MatchString(parts[1]) {
		no(w, 404, "Nothing here.")
		return
	}
	id := parts[1]
	if parts[2] == "open" && r.Method == "POST" {
		s.open(w, r, id)
		return
	}
	p, err := s.space(id)
	if os.IsNotExist(err) {
		no(w, 404, "unknown")
		return
	}
	if err != nil {
		no(w, 500, err.Error())
		return
	}
	hash, base, meta, at := r.Header.Get("X-Hash"), r.Header.Get("X-Base"), r.Header.Get("X-Meta"), r.Header.Get("X-Time")
	want := mac(p.key, r.Method, r.URL.RequestURI(), at, base, meta, hash)
	got, _ := hex.DecodeString(r.Header.Get("X-Sign"))
	if !hmac.Equal(want, got) {
		no(w, 403, "sign")
		return
	}
	if t, err := strconv.ParseInt(at, 10, 64); err != nil || time.Since(time.UnixMilli(t)).Abs() > window {
		no(w, 403, "time")
		return
	}
	// shows the device that this is a server that knows its key, not something pretending to be
	w.Header().Set("X-Proof", hex.EncodeToString(mac(p.key, "proof", r.Header.Get("X-Sign"))))
	switch {
	case parts[2] == "changes" && len(parts) == 3 && r.Method == "GET":
		p.changes(w, r)
	case parts[2] == "i" && len(parts) == 4 && goodName.MatchString(parts[3]):
		p.item(w, r, parts[3], hash, base, meta)
	case parts[2] == "lib" && (r.Method == "GET" || r.Method == "PUT" && len(parts) == 5 && parts[3] == "add"):
		s.serveLibrary(w, r, p, id, parts[3:])
	case parts[2] == "backup" && len(parts) == 3 && r.Method == "GET":
		s.stateMu.Lock()
		at, bad := s.state.BackupAt, s.state.BackupError != ""
		s.stateMu.Unlock()
		say(w, 200, map[string]any{"at": max(at.UnixMilli(), 0), "bad": bad, "apart": s.Backup != ""})
	default:
		no(w, 404, "Nothing here.")
	}
}

// open starts a space for a new set of words. The space's key comes locked with the server code, so
// only someone who has seen this server's screen can start one, and nobody listening learns the key.
func (s *Server) open(w http.ResponseWriter, r *http.Request, id string) {
	b, err := io.ReadAll(io.LimitReader(r.Body, 1024))
	if err != nil {
		return
	}
	raw, _ := base64.StdEncoding.DecodeString(string(b))
	k := sha256.Sum256([]byte("solless-sync code\n" + strings.ReplaceAll(s.Code, "-", "")))
	c, _ := aes.NewCipher(k[:])
	g, _ := cipher.NewGCM(c)
	var key []byte
	if len(raw) > 12 {
		key, err = g.Open(nil, raw[:12], raw[12:], []byte(id))
	}
	if err != nil || len(key) != 32 {
		no(w, 403, "code")
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := filepath.Join(s.dir, "spaces", id)
	if old, err := os.ReadFile(filepath.Join(dir, "key")); err == nil {
		if !hmac.Equal(old, key) {
			no(w, 409, "taken")
			return
		}
	} else if err := os.MkdirAll(dir, 0o700); err != nil {
		no(w, 500, err.Error())
		return
	} else if err := os.WriteFile(filepath.Join(dir, "key"), key, 0o600); err != nil {
		no(w, 500, err.Error())
		return
	}
	say(w, 200, map[string]bool{"ok": true})
}

// changes lists what's new since a number; with wait, it answers as soon as there is something.
func (p *Space) changes(w http.ResponseWriter, r *http.Request) {
	since, _ := strconv.ParseInt(r.URL.Query().Get("since"), 10, 64)
	wait, _ := strconv.Atoi(r.URL.Query().Get("wait"))
	ctx, stop := context.WithTimeout(r.Context(), time.Duration(min(max(wait, 0), 55))*time.Second)
	defer stop()
	for {
		p.mu.Lock()
		seq, more, items := p.seq, p.more, []Item(nil)
		if seq != since {
			if since > seq { // this server was put back from an old copy: the device starts over
				since = 0
			}
			items = p.since(since)
		}
		p.mu.Unlock()
		if items != nil || ctx.Err() != nil {
			if items == nil {
				items = []Item{}
			}
			say(w, 200, map[string]any{"seq": seq, "from": since, "items": items})
			return
		}
		select {
		case <-more:
		case <-ctx.Done():
		}
	}
}

func (p *Space) item(w http.ResponseWriter, r *http.Request, name, hash, base, meta string) {
	rev, _ := strconv.ParseInt(base, 10, 64)
	answer := func(i Item, err error) {
		switch {
		case err == errChanged:
			say(w, 409, map[string]any{"error": "changed", "rev": i.Rev, "gone": i.Gone})
		case err != nil:
			no(w, 500, err.Error())
		default:
			say(w, 200, map[string]int64{"rev": i.Rev})
		}
	}
	switch r.Method {
	case "GET":
		p.mu.Lock()
		i, ok := p.items[name]
		var f *os.File
		var err error
		if ok && !i.Gone {
			f, err = os.Open(p.file(i)) // while it's held, so it can't be replaced in between
		}
		p.mu.Unlock()
		if f == nil {
			if err != nil {
				no(w, 500, "This server has lost one of its files.")
				return
			}
			no(w, 404, "gone")
			return
		}
		defer f.Close()
		w.Header().Set("X-Rev", strconv.FormatInt(i.Rev, 10))
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.FormatInt(i.Size, 10))
		io.Copy(w, f)
	case "PUT":
		if len(meta) > maxMeta || r.ContentLength < 0 || r.ContentLength > maxItem {
			no(w, 413, "That's too big.")
			return
		}
		f, err := os.CreateTemp(filepath.Join(p.dir, "items"), "new-*")
		if err != nil {
			no(w, 507, err.Error())
			return
		}
		defer os.Remove(f.Name())
		h := sha256.New()
		n, err := io.Copy(io.MultiWriter(f, h), r.Body)
		if err == nil {
			err = f.Sync()
		}
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil {
			no(w, 507, err.Error())
			return
		}
		if n != r.ContentLength || hex.EncodeToString(h.Sum(nil)) != hash {
			no(w, 400, "It didn't arrive whole.")
			return
		}
		answer(p.set(Item{Name: name, Size: n, Meta: meta}, rev, f.Name()))
	case "DELETE":
		p.mu.Lock()
		i, ok := p.items[name]
		p.mu.Unlock()
		if !ok || i.Gone {
			say(w, 200, map[string]int64{"rev": i.Rev})
			return
		}
		answer(p.set(Item{Name: name, Meta: i.Meta, Gone: true}, rev, ""))
	default:
		no(w, 405, "no")
	}
}
