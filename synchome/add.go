package synchome

// Putting a new file in the library, from a tablet for example. It goes into one folder of the library,
// so on Linux the service needs to be let into that folder only. Nothing that's there is ever replaced.
//
//	PUT /v1/<space>/lib/add/<a chance name>?at=N     the next piece, locked; one that came already is fine
//	PUT /v1/<space>/lib/add/<a chance name>?done=N   locked {name,folder}; N is the size -> locked {p,had}

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Added is the folder in the library where new files go.
const Added = "Added from my devices"

const maxAdded = 2 << 30

// canAdd: can this server write there? Tried with a hidden file, at most once a minute.
func (s *Server) canAdd() bool {
	l := &s.lib
	l.adding.Lock()
	defer l.adding.Unlock()
	if time.Since(l.tried) < time.Minute {
		return l.add
	}
	dir := filepath.Join(s.Library, Added)
	if _, err := os.Stat(dir); err != nil {
		dir = s.Library
	}
	f, err := os.CreateTemp(dir, ".solless-*")
	if err == nil {
		f.Close()
		os.Remove(f.Name())
	}
	l.add, l.tried = err == nil, time.Now()
	return l.add
}

var badInName = regexp.MustCompile(`[<>:"/\\\\|?*\x00-\x1f\x7f]+`)
var notOnWindows = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)`)

// plainName makes a name that Windows and Linux both take, and that isn't hidden.
func plainName(s string) string {
	s = strings.Join(strings.Fields(badInName.ReplaceAllString(strings.ToValidUTF8(s, ""), " ")), " ")
	for len(s) > 150 {
		_, n := utf8.DecodeLastRuneInString(s)
		s = s[:len(s)-n]
	}
	s = strings.Trim(s, " .")
	if notOnWindows.MatchString(s) {
		s = "_" + s
	}
	return s
}

func (s *Server) addFile(w http.ResponseWriter, r *http.Request, p *Space, id string) {
	if !goodName.MatchString(id) {
		no(w, 404, "Nothing here.")
		return
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, maxPiece+64))
	if err != nil {
		return
	}
	h := sha256.Sum256(b)
	if hex.EncodeToString(h[:]) != r.Header.Get("X-Hash") {
		no(w, 400, "It didn't arrive whole.")
		return
	}
	if len(b) > 12 {
		b, err = p.libraryLock().Open(nil, b[:12], b[12:], []byte("lib/add/"+id+"?"+r.URL.RawQuery))
	}
	if err != nil || len(b) == 0 {
		no(w, 400, "It couldn't be unlocked.")
		return
	}
	s.lib.adding.Lock()
	defer s.lib.adding.Unlock()
	dir := filepath.Join(s.dir, "adding")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		no(w, 507, err.Error())
		return
	}
	part := filepath.Join(dir, id)
	q := r.URL.Query()
	if q.Has("done") {
		size, err := strconv.ParseInt(q.Get("done"), 10, 64)
		var as struct{ Name, Folder string }
		if err != nil || json.Unmarshal(b, &as) != nil {
			no(w, 400, "what?")
			return
		}
		at, had, err := s.settle(part, size, as.Name, as.Folder)
		if err != nil {
			fmt.Println("A file couldn't be added to the library:", err)
			no(w, 507, err.Error())
			return
		}
		out, _ := json.Marshal(map[string]any{"p": at, "had": had})
		p.sendLocked(w, r, out)
		return
	}
	at, err := strconv.ParseInt(q.Get("at"), 10, 64)
	if err != nil || at < 0 || at+int64(len(b)) > maxAdded {
		no(w, 413, "That's too big.")
		return
	}
	if at == 0 { // what was left by devices that never finished
		es, _ := os.ReadDir(dir)
		for _, e := range es {
			if i, err := e.Info(); err == nil && time.Since(i.ModTime()) > 48*time.Hour {
				os.Remove(filepath.Join(dir, e.Name()))
			}
		}
	}
	f, err := os.OpenFile(part, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		no(w, 507, err.Error())
		return
	}
	defer f.Close()
	i, err := f.Stat()
	if err != nil || at > i.Size() {
		no(w, 400, "A piece is missing.")
		return
	}
	if _, err = f.WriteAt(b, at); err != nil {
		no(w, 507, err.Error())
		return
	}
	say(w, 200, map[string]bool{"ok": true})
}

// settle checks a file that has come and gives it its place. adding is held.
func (s *Server) settle(part string, size int64, name, folder string) (at string, had bool, err error) {
	f, err := os.Open(part)
	if err != nil {
		return "", false, err
	}
	defer os.Remove(part)
	defer f.Close()
	i, err := f.Stat()
	if err != nil || i.Size() != size {
		return "", false, errors.New("it didn't arrive whole")
	}
	start := make([]byte, 1024)
	n, _ := io.ReadFull(f, start)
	start = start[:n]
	ext := strings.ToLower(filepath.Ext(name))
	name = strings.TrimSuffix(name, filepath.Ext(name))
	switch {
	case bytes.Contains(start, []byte("%PDF-")):
		ext = ".pdf"
	case bytes.HasPrefix(start, []byte("\xff\xd8\xff")):
		ext = ".jpg"
	case bytes.HasPrefix(start, []byte("\x89PNG")):
		ext = ".png"
	default:
		return "", false, fmt.Errorf("it isn't a PDF or a picture (%s)", ext)
	}
	h := sha256.New()
	if _, err = f.Seek(0, io.SeekStart); err == nil {
		_, err = io.Copy(h, f)
	}
	if err != nil {
		return "", false, err
	}
	sum := hex.EncodeToString(h.Sum(nil)[:16])
	if err := s.look(); err != nil {
		return "", false, err
	}
	s.lib.mu.Lock()
	for _, x := range s.lib.files {
		if x.Hash == sum && x.Size == size {
			at = x.Path
		}
	}
	s.lib.mu.Unlock()
	if at != "" {
		return at, true, nil
	}
	if name = plainName(name); name == "" {
		name = "Untitled"
	}
	into := Added
	if folder = plainName(folder); folder != "" {
		into += "/" + folder
	}
	root, err := os.OpenRoot(s.Library) // a link in there can't lead it elsewhere
	if err != nil {
		return "", false, err
	}
	defer root.Close()
	if err := root.MkdirAll(into, 0o775); err != nil {
		return "", false, err
	}
	tmp := into + "/.solless-" + filepath.Base(part)
	out, err := root.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o664)
	if err != nil {
		return "", false, err
	}
	if _, err = f.Seek(0, io.SeekStart); err == nil {
		_, err = io.Copy(out, f)
	}
	if err == nil {
		err = out.Sync()
	}
	if e := out.Close(); err == nil {
		err = e
	}
	for k := 1; err == nil && k < 1000; k++ {
		at = into + "/" + name + ext
		if k > 1 {
			at = fmt.Sprintf("%s/%s (%d)%s", into, name, k, ext)
		}
		// an empty file takes the name, which fails when there is one; then the whole file takes its place
		var x *os.File
		if x, err = root.OpenFile(at, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o664); err != nil {
			if os.IsExist(err) {
				err = nil
				continue
			}
			break
		}
		x.Close()
		if err = root.Rename(tmp, at); err != nil {
			root.Remove(at)
			break
		}
		s.lib.mu.Lock()
		s.lib.looked = time.Time{}
		s.lib.mu.Unlock()
		return at, false, nil
	}
	root.Remove(tmp)
	if err == nil {
		err = errors.New("there are too many with that name")
	}
	return "", false, err
}
