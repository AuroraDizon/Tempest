package synchome

// The library: an ordinary folder of PDFs and pictures on this computer, shown in Neptune and Tempest.
// What's there is only read, never changed; new files can be added (add.go). Unlike the boxes, this server can read them; on the way to a
// device they are locked with a key made from the space's key, and tied to the very question asked.
//
//	GET /v1/<space>/lib                      {files:[{i,p,s,v,h}], other, ready, add}
//	GET /v1/<space>/lib/<i>?v=&at=&n=        a piece of a file, so a large one needn't be fetched whole
//
// i is made from the path, v changes when the file does, h is the checksum of what's in it (missing until
// it has been worked out). The first set of words that asks owns the library: other people who sync through
// this server don't get to see it. Choosing the folder again forgets that.

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const maxPiece = 4 << 20

type file struct {
	ID   string `json:"i"`
	Path string `json:"p"`
	Size int64  `json:"s"`
	Ver  string `json:"v"`
	Hash string `json:"h,omitempty"`
}

type library struct {
	mu     sync.Mutex
	files  map[string]file
	sums   map[string]string // path, version -> checksum
	other  int
	bad    int
	looked time.Time
	busy   bool // checksums are being worked out
	add    bool // new files can be put in
	tried  time.Time
	adding sync.Mutex
	err    error
}

func (s *Server) sumsFile() string { return filepath.Join(s.dir, "library-sums.json") }

// look reads which files there are, at most every few seconds.
func (s *Server) look() error {
	l := &s.lib
	l.mu.Lock()
	defer l.mu.Unlock()
	if time.Since(l.looked) < 5*time.Second {
		return l.err
	}
	if l.sums == nil {
		l.sums = map[string]string{}
		if b, err := os.ReadFile(s.sumsFile()); err == nil {
			json.Unmarshal(b, &l.sums)
		}
	}
	files, other, bad := map[string]file{}, 0, 0
	_, err := os.ReadDir(s.Library)
	if err == nil {
		filepath.WalkDir(s.Library, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				bad++
				return nil
			}
			if p != s.Library && (strings.HasPrefix(d.Name(), ".") || d.Name() == "$RECYCLE.BIN" || d.Name() == "System Volume Information" || d.Name() == "lost+found") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if !d.Type().IsRegular() {
				return nil
			}
			switch strings.ToLower(filepath.Ext(p)) {
			case ".pdf", ".jpg", ".jpeg", ".png":
			default:
				other++
				return nil
			}
			i, err := d.Info()
			if err != nil {
				return nil
			}
			rel, _ := filepath.Rel(s.Library, p)
			rel = filepath.ToSlash(rel)
			h := sha256.Sum256([]byte(rel))
			f := file{ID: hex.EncodeToString(h[:16]), Path: rel, Size: i.Size(), Ver: version(i)}
			f.Hash = l.sums[rel+"\n"+f.Ver]
			files[f.ID] = f
			return nil
		})
		l.files, l.other, l.bad = files, other, bad
	}
	l.err, l.looked = err, time.Now()
	n := len(l.files)
	s.tell(func(t *State) {
		t.Files, t.Unreadable, t.LibError = n, bad, ""
		if err != nil {
			t.LibError = err.Error()
		}
	})
	if err == nil && !l.busy {
		l.busy = true
		go s.sum()
	}
	return err
}

func version(i fs.FileInfo) string {
	return strconv.FormatInt(i.Size(), 36) + "-" + strconv.FormatInt(i.ModTime().UnixNano(), 36)
}

// sum works out the checksums that are missing, one file after another.
func (s *Server) sum() {
	l := &s.lib
	save := func() {
		l.mu.Lock()
		now := map[string]string{} // only of files that are still there
		for _, f := range l.files {
			if f.Hash != "" {
				now[f.Path+"\n"+f.Ver] = f.Hash
			}
		}
		l.sums = now
		b, _ := json.Marshal(now)
		l.mu.Unlock()
		putFile(s.sumsFile(), b)
	}
	l.mu.Lock()
	todo := []file{}
	for _, f := range l.files {
		if f.Hash == "" {
			todo = append(todo, f)
		}
	}
	l.mu.Unlock()
	sort.Slice(todo, func(a, b int) bool { return todo[a].Size < todo[b].Size })
	saved := time.Now()
	for _, f := range todo {
		h := sha256.New()
		g, ver, err := s.openFile(f)
		if err != nil {
			continue
		}
		_, err = io.Copy(h, g)
		i, e := g.Stat()
		g.Close()
		if err != nil || e != nil || ver != f.Ver || version(i) != f.Ver { // still being copied here, perhaps
			continue
		}
		l.mu.Lock()
		if x, ok := l.files[f.ID]; ok && x.Ver == f.Ver {
			x.Hash = hex.EncodeToString(h.Sum(nil)[:16])
			l.files[f.ID] = x
			l.sums[x.Path+"\n"+x.Ver] = x.Hash
		}
		l.mu.Unlock()
		if time.Since(saved) > 30*time.Second {
			save()
			saved = time.Now()
		}
	}
	if len(todo) > 0 {
		save()
	}
	l.mu.Lock()
	l.busy = false
	l.mu.Unlock()
}

// openFile can't be led out of the library's folder, whatever a link in it says.
func (s *Server) openFile(f file) (*os.File, string, error) {
	r, err := os.OpenRoot(s.Library)
	if err != nil {
		return nil, "", err
	}
	defer r.Close()
	g, err := r.Open(filepath.FromSlash(f.Path))
	if err != nil {
		return nil, "", err
	}
	i, err := g.Stat()
	if err != nil {
		g.Close()
		return nil, "", err
	}
	return g, version(i), nil
}

// mine: does the library belong to this space? The first one that asks gets it.
func (s *Server) mine(id string) bool {
	s.lib.mu.Lock()
	defer s.lib.mu.Unlock()
	f := filepath.Join(s.dir, "library-owner.json")
	var o struct{ Dir, Space string }
	b, err := os.ReadFile(f)
	if err != nil && !os.IsNotExist(err) {
		return false
	}
	json.Unmarshal(b, &o)
	if o.Dir != s.Library || o.Space == "" {
		o.Dir, o.Space = s.Library, id
		b, _ = json.Marshal(o)
		if putFile(f, b) != nil {
			return false
		}
	}
	return o.Space == id
}

// FreeLibrary lets the next set of words that asks have the library.
func FreeLibrary(dir string) error {
	err := os.Remove(filepath.Join(dir, "library-owner.json"))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

func (p *Space) libraryLock() cipher.AEAD {
	c, _ := aes.NewCipher(mac(p.key, "library"))
	g, _ := cipher.NewGCM(c)
	return g
}

func (p *Space) sendLocked(w http.ResponseWriter, r *http.Request, b []byte) {
	iv := make([]byte, 12, 12+len(b)+16)
	rand.Read(iv)
	out := p.libraryLock().Seal(iv, iv, b, []byte(r.Header.Get("X-Sign")))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(len(out)))
	w.Write(out)
}

func (s *Server) serveLibrary(w http.ResponseWriter, r *http.Request, p *Space, id string, rest []string) {
	if s.Library == "" {
		no(w, 404, "no library")
		return
	}
	if !s.mine(id) {
		no(w, 403, "not your library")
		return
	}
	if len(rest) == 2 && r.Method == "PUT" {
		s.addFile(w, r, p, rest[1])
		return
	}
	if err := s.look(); err != nil {
		no(w, 503, "library away")
		return
	}
	send := func(b []byte) { p.sendLocked(w, r, b) }
	add := len(rest) == 0 && s.canAdd()
	l := &s.lib
	if len(rest) == 0 {
		l.mu.Lock()
		o := struct {
			Files []file `json:"files"`
			Other int    `json:"other"`
			Ready bool   `json:"ready"`
			Add   bool   `json:"add"`
		}{[]file{}, l.other, true, add}
		for _, f := range l.files {
			o.Files = append(o.Files, f)
			o.Ready = o.Ready && f.Hash != ""
		}
		l.mu.Unlock()
		sort.Slice(o.Files, func(a, b int) bool { return o.Files[a].Path < o.Files[b].Path })
		b, _ := json.Marshal(o)
		send(b)
		return
	}
	l.mu.Lock()
	f, ok := l.files[rest[0]]
	l.mu.Unlock()
	if !ok || len(rest) != 1 {
		no(w, 404, "gone")
		return
	}
	g, ver, err := s.openFile(f)
	if err != nil {
		if os.IsNotExist(err) {
			no(w, 404, "gone")
		} else {
			no(w, 503, "library away")
		}
		return
	}
	defer g.Close()
	q := r.URL.Query()
	at, e1 := strconv.ParseInt(q.Get("at"), 10, 64)
	n, e2 := strconv.ParseInt(q.Get("n"), 10, 64)
	if q.Get("v") != ver {
		no(w, 409, "changed")
		return
	}
	if e1 != nil || e2 != nil || at < 0 || n < 1 || n > maxPiece || at > f.Size-n {
		no(w, 400, "no such piece")
		return
	}
	b := make([]byte, n)
	if _, err := g.ReadAt(b, at); err != nil && err != io.EOF {
		no(w, 503, "library away")
		return
	}
	send(b)
}
