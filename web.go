package main

// What Tempest's window asks for: a small web server only this computer can reach, only with the
// key handed to Tempest's own window.

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"tempest/synchome"
)

//go:embed web
var webFS embed.FS

type App struct {
	shelf   Shelf
	updates *synchome.Fresh // updates from the home server
	home    *synchome.Home  // the switch "Use this PC to sync my devices"
	reader  Reader
	port    int
	token   string

	mu      sync.Mutex
	tickets map[string]time.Time
	windows map[chan struct{}]bool
	seen    time.Time // when the last window left (or the app started)
	files   []string  // everything opened with Tempest since it started
	fresh   []int     // the ones the window hasn't been told about
}

func newID(n int) string { b := make([]byte, n); rand.Read(b); return hex.EncodeToString(b) }

func newApp(dir, copies string) *App {
	return &App{home: synchome.NewHome(), shelf: Shelf{dir: dir, copies: copies}, reader: Reader{dir: filepath.Join(dir, "reader")}, token: newID(24), tickets: map[string]time.Time{}, windows: map[chan struct{}]bool{}, seen: time.Now().Add(time.Minute)}
}

type pong struct {
	Open bool
	URL  string
}

func (s session) ping(files []string) (v pong, ok bool) {
	b, _ := json.Marshal(files)
	req, _ := http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/ping", s.Port), bytes.NewReader(b))
	req.Header.Set("X-Tempest", s.Token)
	cl := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{}}
	r, err := cl.Do(req)
	if err != nil {
		return v, false
	}
	defer r.Body.Close()
	return v, r.StatusCode == 200 && json.NewDecoder(r.Body).Decode(&v) == nil
}

func (a *App) addIncoming(files []string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, f := range files {
		a.fresh = append(a.fresh, len(a.files))
		a.files = append(a.files, f)
	}
	for w := range a.windows {
		select {
		case w <- struct{}{}:
		default:
		}
	}
}

func (a *App) idle(d time.Duration) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.windows) == 0 && time.Since(a.seen) > d
}

// ticket makes an address that lets one window in, once.
func (a *App) ticket() string {
	t := newID(20)
	a.mu.Lock()
	a.tickets[t] = time.Now()
	a.mu.Unlock()
	return a.origin() + "/enter?t=" + t
}

func (a *App) origin() string { return fmt.Sprintf("http://127.0.0.1:%d", a.port) }
func (a *App) cookie() string { return fmt.Sprintf("tempest_%d", a.port) }

func same(x, y string) bool { return subtle.ConstantTimeCompare([]byte(x), []byte(y)) == 1 }

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Cache-Control", "no-store")
	h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	// a web page somewhere else can't reach in under another name
	if r.Host != fmt.Sprintf("127.0.0.1:%d", a.port) {
		http.Error(w, "Tempest only answers on this computer.", 403)
		return
	}
	switch p := r.URL.Path; {
	case p == "/ping":
		if !same(r.Header.Get("X-Tempest"), a.token) {
			http.Error(w, "no", 403)
			return
		}
		var files []string
		json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&files)
		a.addIncoming(files)
		a.mu.Lock()
		v := pong{Open: len(a.windows) > 0}
		a.mu.Unlock()
		if !v.Open {
			v.URL = a.ticket()
		}
		reply(w, v)
	case p == "/enter":
		t := r.URL.Query().Get("t")
		a.mu.Lock()
		at, ok := a.tickets[t]
		delete(a.tickets, t)
		a.mu.Unlock()
		if ok && time.Since(at) < 2*time.Minute {
			http.SetCookie(w, &http.Cookie{Name: a.cookie(), Value: a.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		http.Redirect(w, r, "/", http.StatusFound)
	case strings.HasPrefix(p, "/_"):
		c, err := r.Cookie(a.cookie())
		if err != nil || !same(c.Value, a.token) {
			http.Error(w, "Open Tempest from its icon to get in.", 401)
			return
		}
		// other programs on this computer have pages too (same address, other port): only ours may ask
		if o := r.Header.Get("Origin"); o != a.origin() && !(o == "" && r.Header.Get("Sec-Fetch-Site") == "same-origin") {
			http.Error(w, "Not from Tempest's window.", 403)
			return
		}
		a.files_(w, r, p)
	default:
		static(w, r)
	}
}

func fail(w http.ResponseWriter, err error) {
	code := 500
	if os.IsNotExist(err) {
		code = 404
	}
	http.Error(w, err.Error(), code)
}

func (a *App) files_(w http.ResponseWriter, r *http.Request, p string) {
	s := &a.shelf
	switch {
	case p == "/_net":
		a.net(w, r)
	case p == "/_update":
		a.updates.ServeHTTP(w, r)
	case p == "/_home" || p == "/_find":
		a.home.ServeHTTP(w, r)
	case p == "/_read" || p == "/_read/get":
		a.read(w, r)
	case strings.HasPrefix(p, "/_reader/"):
		a.readerFile(w, p[9:])
	case p == "/_live": // held open by the window for as long as it lives
		a.live(w, r)
	case p == "/_in/":
		a.mu.Lock()
		out := []map[string]string{}
		for _, i := range a.fresh {
			n := filepath.Base(a.files[i])
			out = append(out, map[string]string{"id": strconv.Itoa(i), "name": n, "type": kind(n)})
		}
		a.fresh = nil
		a.mu.Unlock()
		reply(w, out)
	case strings.HasPrefix(p, "/_in/"):
		i, err := strconv.Atoi(p[5:])
		a.mu.Lock()
		name := ""
		if err == nil && i >= 0 && i < len(a.files) {
			name = a.files[i]
		}
		a.mu.Unlock()
		send(w, name)
	case strings.HasPrefix(p, "/_copy/"):
		id := p[7:]
		if !goodID.MatchString(id) {
			http.Error(w, "bad name", 400)
			return
		}
		switch r.Method {
		case "PUT":
			at, err := s.copyTo(id, r.URL.Query().Get("folder"), r.URL.Query().Get("name"), r.Body)
			if err != nil {
				fail(w, err)
				return
			}
			io.WriteString(w, at)
		case "DELETE":
			if err := s.uncopy(id); err != nil {
				fail(w, err)
			}
		case "POST":
			at := s.copyOf(id)
			if at == "" {
				http.Error(w, "There's no copy yet.", 404)
				return
			}
			showInFolder(at)
		}
	case strings.HasPrefix(p, "/_data/"):
		name := p[7:]
		if name == "" && r.Method == "GET" {
			reply(w, s.list())
			return
		}
		if id, ok := strings.CutSuffix(name, "/ink"); ok && goodID.MatchString(id) && r.Method == "GET" {
			w.Header().Set("Content-Type", "application/json")
			if err := s.ink(id, w); err != nil {
				fail(w, err)
			}
			return
		}
		if goodID.MatchString(name) && r.Method == "DELETE" {
			if err := s.drop(name); err != nil {
				fail(w, err)
			}
			return
		}
		at := s.path(name)
		if at == "" {
			http.Error(w, "bad name", 400)
			return
		}
		switch r.Method {
		case "GET":
			send(w, at)
		case "DELETE":
			if !goodMoment.MatchString(name) {
				http.Error(w, "bad name", 400)
				return
			}
			if err := os.Remove(at); err != nil && !os.IsNotExist(err) {
				fail(w, err)
			}
		case "PUT":
			if r.ContentLength < 0 {
				http.Error(w, "no length", 411)
				return
			}
			if err := write(at, r.Body, r.ContentLength); err != nil {
				fail(w, err)
			}
		}
	default:
		http.NotFound(w, r)
	}
}

func (a *App) live(w http.ResponseWriter, r *http.Request) {
	f, ok := w.(http.Flusher)
	if !ok {
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	c := make(chan struct{}, 1)
	a.mu.Lock()
	a.windows[c] = true
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		delete(a.windows, c)
		a.seen = time.Now()
		a.mu.Unlock()
	}()
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	io.WriteString(w, ": here\n\n")
	f.Flush()
	for {
		var err error
		select {
		case <-r.Context().Done():
			return
		case <-c:
			_, err = io.WriteString(w, "data: files\n\n")
		case <-tick.C:
			_, err = io.WriteString(w, ": still here\n\n")
		}
		if err != nil {
			return
		}
		f.Flush()
	}
}

func send(w http.ResponseWriter, name string) {
	f, err := os.Open(name)
	if err != nil {
		fail(w, err)
		return
	}
	defer f.Close()
	i, err := f.Stat()
	if err != nil || i.IsDir() {
		http.NotFound(w, nil)
		return
	}
	w.Header().Set("Content-Type", kind(name))
	w.Header().Set("Content-Length", strconv.FormatInt(i.Size(), 10))
	io.Copy(w, f)
}

// not from the PC's registry, which can be wrong
func kind(name string) string {
	t := map[string]string{".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".wasm": "application/wasm", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".json": "application/json",
		".woff2": "font/woff2", ".ttf": "font/ttf", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".bmp": "image/bmp", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8"}[strings.ToLower(filepath.Ext(name))]
	if t == "" {
		return "application/octet-stream"
	}
	return t
}

func static(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	b, err := fs.ReadFile(webFS, "web/"+name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", kind(name))
	w.Write(b)
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
