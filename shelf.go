package main

// Notebooks on disk. Each is a folder in Tempest's own data folder; the ordinary PDFs with the
// writing on them go where people look for their files: Documents\Tempest.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type Shelf struct {
	dir, copies string
	mu          sync.Mutex // guards copies.json and the copies
}

var (
	goodID     = regexp.MustCompile(`^[A-Za-z0-9-]{1,40}$`)
	goodMoment = regexp.MustCompile(`^warp-[A-Za-z0-9-]{1,35}/(pages|base)/[A-Za-z0-9-]{1,60}\.json$`) // of Time warp (warp.js): the only single files that are ever deleted
	goodPath   = regexp.MustCompile(`^(settings\.json|[A-Za-z0-9-]{1,40}/(notebook\.json|cover\.jpg|(pages|files|pics|base)/[A-Za-z0-9-]{1,60}\.(json|pdf|png|jpg)))$`)
)

func (s *Shelf) books() string { return filepath.Join(s.dir, "notebooks") }

// home is where a notebook's folder is. Time warp's moments (warp-<notebook>) and what's kept of the
// library aren't notebooks, and stay apart from them.
func (s *Shelf) home(id string) string {
	if strings.HasPrefix(id, "warp-") {
		return filepath.Join(s.dir, "warp")
	}
	if id == "library" {
		return s.dir
	}
	return s.books()
}

func (s *Shelf) path(name string) string {
	if !goodPath.MatchString(name) {
		return ""
	}
	if name == "settings.json" {
		return filepath.Join(s.dir, name)
	}
	id, _, _ := strings.Cut(name, "/")
	return filepath.Join(s.home(id), filepath.FromSlash(name))
}

func (s *Shelf) list() []string {
	out := []string{}
	es, _ := os.ReadDir(s.books())
	for _, e := range es {
		if _, err := os.Stat(filepath.Join(s.books(), e.Name(), "notebook.json")); err == nil && goodID.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	return out
}

// ink sends the ink of every page as one answer: {"page id": [...], ...}
func (s *Shelf) ink(id string, w io.Writer) error {
	dir := filepath.Join(s.books(), id, "pages")
	es, err := os.ReadDir(dir)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	sep := "{"
	for _, e := range es {
		p, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !goodID.MatchString(p) {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil || !json.Valid(b) {
			b = []byte("null")
		}
		fmt.Fprintf(w, "%s%q:", sep, p)
		w.Write(b)
		sep = ","
	}
	if sep == "{" {
		io.WriteString(w, "{")
	}
	_, err = io.WriteString(w, "}")
	return err
}

// write puts a whole file in place at once, so a power cut leaves either the old one or the new one.
func write(name string, r io.Reader, size int64) error {
	if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(name), "new-*.tmp")
	if err != nil {
		return err
	}
	n, err := io.Copy(f, r)
	if err == nil && size >= 0 && n != size {
		err = errors.New("the file didn't arrive whole")
	}
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	for i := 0; err == nil; i++ { // a virus scanner may hold the old one for a moment
		if err = os.Rename(f.Name(), name); err == nil {
			return nil
		} else if i < 8 {
			time.Sleep(60 * time.Millisecond)
			err = nil
		}
	}
	os.Remove(f.Name())
	return err
}

func (s *Shelf) drop(id string) error { return os.RemoveAll(filepath.Join(s.home(id), id)) }

// ---- the ordinary PDF copies

type copied struct {
	Path string
	Time time.Time // as Tempest left it: if it's different now, someone else changed the file
	Size int64
}

func (s *Shelf) copyList() map[string]copied {
	m := map[string]copied{}
	if b, err := os.ReadFile(filepath.Join(s.dir, "copies.json")); err == nil {
		json.Unmarshal(b, &m)
	}
	return m
}

func (s *Shelf) saveList(m map[string]copied) error {
	b, _ := json.MarshalIndent(m, "", " ")
	return write(filepath.Join(s.dir, "copies.json"), strings.NewReader(string(b)), int64(len(b)))
}

func (c copied) ours() bool {
	i, err := os.Stat(c.Path)
	return err == nil && i.Size() == c.Size && i.ModTime().Equal(c.Time)
}

var badName = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]+`)
var reserved = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)`)

func fileName(s, instead string) string {
	s = strings.Trim(strings.Join(strings.Fields(badName.ReplaceAllString(s, " ")), " "), " .")
	if r := []rune(s); len(r) > 100 {
		s = strings.TrimSpace(string(r[:100]))
	}
	if s == "" {
		return instead
	}
	if reserved.MatchString(s) {
		s = "_" + s
	}
	return s
}

func (s *Shelf) copyTo(id, folder, name string, r io.Reader) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := s.copies
	if folder != "" {
		dir = filepath.Join(dir, fileName(folder, "Folder"))
	}
	list := s.copyList()
	old, had := list[id]
	mine := had && old.ours()
	base, at := fileName(name, "Notebook"), ""
	for n := 1; n < 1000; n++ {
		at = filepath.Join(dir, base+".pdf")
		if n > 1 {
			at = filepath.Join(dir, fmt.Sprintf("%s (%d).pdf", base, n))
		}
		if mine && strings.EqualFold(at, old.Path) {
			break
		}
		if _, err := os.Lstat(at); os.IsNotExist(err) {
			break // never over a file that isn't ours
		}
	}
	if err := write(at, r, -1); err != nil {
		if mine {
			return "", errors.New("Its PDF is open in another program. Close it there and Tempest will try again.")
		}
		return "", err
	}
	if mine && !strings.EqualFold(at, old.Path) { // renamed or moved
		os.Remove(old.Path)
		s.tidy(filepath.Dir(old.Path))
	}
	i, err := os.Stat(at)
	if err != nil {
		return "", err
	}
	list[id] = copied{at, i.ModTime(), i.Size()}
	return at, s.saveList(list)
}

func (s *Shelf) copyOf(id string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.copyList()[id].Path
}

func (s *Shelf) uncopy(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.copyList()
	if c, ok := list[id]; ok {
		if c.ours() {
			if err := os.Remove(c.Path); err != nil {
				return err
			}
			s.tidy(filepath.Dir(c.Path))
		}
		delete(list, id)
		return s.saveList(list)
	}
	return nil
}

// tidy takes away a folder of Tempest's own that has become empty.
func (s *Shelf) tidy(dir string) {
	if rel, err := filepath.Rel(s.copies, dir); err == nil && rel != "." && !strings.HasPrefix(rel, "..") {
		os.Remove(dir) // refuses if there's anything in it
	}
}
