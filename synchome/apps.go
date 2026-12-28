package synchome

// The home server also keeps the newest Tempest and Neptune, so that every device can update by itself.
// Only what's signed with the makers' update key is taken in, and only when it's newer than what's here, so it
// doesn't matter who brings it (tools/publish does). The apps check what they get once more (fresh.go).
//
//	GET /v1/apps              {"apps":{"tempest":{"list":...,"sig":...}}}; list is the signed list, in base64
//	GET /v1/apps/tempest/android.apk
//	PUT /v1/apps/tempest/android.apk   with the list and its signature in X-List and X-Sig

import (
	"crypto/ed25519"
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
	"strings"
	"sync"
)

// UpdateKey is the public half; the private one is never in the source. A fork puts its own here.
var UpdateKey = "siV07bAnaN1FQEwht/Mndy2GMjHLS1ujwR0/vB+xF+I="

const maxApp = 300 << 20

var (
	goodApp     = regexp.MustCompile(`^[a-z]{2,20}$`)
	goodAppFile = regexp.MustCompile(`^(windows\.exe|android\.apk)$`)
	goodVersion = regexp.MustCompile(`^\d{1,4}(\.\d{1,4}){1,3}$`)
)

// List says what a release consists of.
type List struct {
	App     string            `json:"app"`
	Version string            `json:"version"`
	Files   map[string]string `json:"files"` // name -> SHA-256
}

type signed struct {
	List string `json:"list"`
	Sig  string `json:"sig"`
}

func (s signed) check() (l List, err error) {
	pub, _ := base64.StdEncoding.DecodeString(UpdateKey)
	list, e1 := base64.StdEncoding.DecodeString(s.List)
	sig, e2 := base64.StdEncoding.DecodeString(s.Sig)
	if e1 != nil || e2 != nil || len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, list, sig) {
		return l, errors.New("the signature doesn't match")
	}
	if json.Unmarshal(list, &l) != nil || !goodApp.MatchString(l.App) || !goodVersion.MatchString(l.Version) || len(l.Files) == 0 {
		return l, errors.New("the list can't be read")
	}
	for n, h := range l.Files {
		if b, err := hex.DecodeString(h); !goodAppFile.MatchString(n) || err != nil || len(b) != sha256.Size {
			return l, errors.New("the list can't be read")
		}
	}
	return l, nil
}

// Newer compares versions like 1.10.0 and 1.9.2.
func Newer(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range min(len(x), len(y)) {
		if len(x[i]) != len(y[i]) {
			return len(x[i]) > len(y[i])
		}
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return len(x) > len(y)
}

var appsMu sync.Mutex

func (s *Server) kept(app string) (g signed, l List, ok bool) {
	b, err := os.ReadFile(filepath.Join(s.dir, "apps", app+".json"))
	if err != nil || json.Unmarshal(b, &g) != nil {
		return
	}
	l, err = g.check()
	return g, l, err == nil && l.App == app
}

func (s *Server) serveApps(w http.ResponseWriter, r *http.Request, parts []string) {
	dir := filepath.Join(s.dir, "apps")
	switch {
	case r.Method == "GET" && len(parts) == 0:
		out := map[string]signed{}
		es, _ := os.ReadDir(dir)
		for _, e := range es {
			if app, is := strings.CutSuffix(e.Name(), ".json"); is && goodApp.MatchString(app) {
				if g, _, ok := s.kept(app); ok {
					out[app] = g
				}
			}
		}
		say(w, 200, map[string]any{"apps": out})
	case len(parts) != 2 || !goodApp.MatchString(parts[0]) || !goodAppFile.MatchString(parts[1]):
		no(w, 404, "Nothing here.")
	case r.Method == "GET":
		_, l, ok := s.kept(parts[0])
		if !ok || l.Files[parts[1]] == "" {
			no(w, 404, "gone")
			return
		}
		f, err := os.Open(filepath.Join(dir, parts[0]+"-"+l.Version+"-"+parts[1]))
		if err != nil {
			no(w, 404, "gone")
			return
		}
		defer f.Close()
		i, _ := f.Stat()
		w.Header().Set("Content-Type", "application/octet-stream")
		http.ServeContent(w, r, "", i.ModTime(), f)
	case r.Method == "PUT":
		g := signed{r.Header.Get("X-List"), r.Header.Get("X-Sig")}
		l, err := g.check()
		if err != nil || l.App != parts[0] || l.Files[parts[1]] == "" {
			no(w, 403, "sign")
			return
		}
		if r.ContentLength < 1 || r.ContentLength > maxApp {
			no(w, 413, "That's too big.")
			return
		}
		appsMu.Lock()
		defer appsMu.Unlock()
		if _, had, ok := s.kept(l.App); ok && !Newer(l.Version, had.Version) {
			no(w, 409, "Version "+had.Version+" is already here.")
			return
		}
		if err := s.takeApp(dir, g, l, parts[1], r); err != nil {
			no(w, 507, err.Error())
			return
		}
		say(w, 200, map[string]bool{"ok": true})
	default:
		no(w, 405, "no")
	}
}

// takeApp keeps one file of a release. The release only counts once all of its files are here.
func (s *Server) takeApp(dir string, g signed, l List, name string, r *http.Request) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	at := func(n string) string { return filepath.Join(dir, l.App+"-"+l.Version+"-"+n) }
	f, err := os.CreateTemp(dir, "new-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), io.LimitReader(r.Body, maxApp))
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != l.Files[name] {
		return errors.New("It isn't the file that was signed.")
	}
	if err := os.Rename(f.Name(), at(name)); err != nil {
		return err
	}
	for n := range l.Files {
		if _, err := os.Stat(at(n)); err != nil {
			return nil // more to come
		}
	}
	b, _ := json.Marshal(g)
	to := filepath.Join(dir, l.App+".json")
	if err := os.WriteFile(to+".new", b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(to+".new", to); err != nil {
		return err
	}
	es, _ := os.ReadDir(dir) // the older ones
	for _, e := range es {
		if n := e.Name(); strings.HasPrefix(n, l.App+"-") && !strings.HasPrefix(n, l.App+"-"+l.Version+"-") {
			os.Remove(filepath.Join(dir, n))
		}
	}
	return nil
}
