package synchome

// Backups: every hour that something changed, a list of all boxes as they are now. A box is a file
// that never changes once it's there, so it's kept once however many lists name it: as a hard link on
// the same disk, as a copy on another. All lists stay for a day, then one a day for a month, then one a month.
//
//	<backups>/server-code.txt
//	<backups>/<space>/key
//	<backups>/<space>/lists/20261227-150405.json
//	<backups>/<space>/boxes/<name>.<rev>.<epoch>
//
// The epoch is a chance number of the space's folder. It tells boxes apart that got the same number
// because the server was set up again or put back from an old copy.
//
// Going back never rewrites numbers: the old boxes come back as new changes, so every device takes them
// in the way it takes any other change, and what was made since stays.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	stampForm = "20060102-150405"
	askFile   = "restore.txt" // solless-sync restore puts the wanted moment here; the running server does it
)

var goodStamp = regexp.MustCompile(`^\d{8}-\d{6}$`)

type list struct {
	V     int    `json:"v"`
	Seq   int64  `json:"seq"`
	Epoch string `json:"epoch"`
	Items []kept `json:"items"`
}

type kept struct {
	Item
	Epoch string `json:"e"`
}

func (s *Server) backups() string {
	if s.Backup != "" {
		return s.Backup
	}
	return filepath.Join(s.dir, "backups")
}

// putFile puts a whole small file in place at once.
func putFile(name string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(name), "new-*")
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(f.Name(), name)
	}
	if err != nil {
		os.Remove(f.Name())
	}
	return err
}

func newEpoch() string {
	b := make([]byte, 4)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func (p *Space) epoch(renew bool) (string, error) {
	f := filepath.Join(p.dir, "epoch")
	if b, err := os.ReadFile(f); err == nil && len(b) == 8 && !renew {
		return string(b), nil
	} else if err != nil && !os.IsNotExist(err) {
		return "", err
	}
	e := newEpoch()
	return e, putFile(f, []byte(e))
}

// Stamps lists the moments of one space, oldest first.
func stamps(dir string) (out []string) {
	es, _ := os.ReadDir(filepath.Join(dir, "lists"))
	for _, e := range es {
		if n, ok := strings.CutSuffix(e.Name(), ".json"); ok && goodStamp.MatchString(n) {
			out = append(out, n)
		}
	}
	sort.Strings(out)
	return
}

func readList(dir, stamp string) (l list, err error) {
	b, err := os.ReadFile(filepath.Join(dir, "lists", stamp+".json"))
	if err == nil {
		err = json.Unmarshal(b, &l)
	}
	if err == nil && l.V != 1 {
		err = errors.New("unknown kind of backup")
	}
	return
}

func boxName(k kept) string {
	return k.Name + "." + strconv.FormatInt(k.Rev, 10) + "." + k.Epoch
}

// place copies a file, or links it when both are on one disk. The size tells whether it's whole.
func place(from, to string, size int64, link bool) error {
	if i, err := os.Stat(to); err == nil && i.Size() == size {
		return nil
	}
	if link && os.Link(from, to) == nil {
		return nil
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.CreateTemp(filepath.Dir(to), "new-*")
	if err != nil {
		return err
	}
	n, err := io.Copy(out, in)
	if err == nil && n != size {
		err = fmt.Errorf("%s has the wrong size", filepath.Base(from))
	}
	if err == nil {
		err = out.Sync()
	}
	if e := out.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(out.Name(), to)
	}
	if err != nil {
		os.Remove(out.Name())
	}
	return err
}

// keep makes a backup of one space, unless nothing changed since the last one.
func (p *Space) keep(dir string, now time.Time) error {
	for _, d := range []string{"lists", "boxes"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o700); err != nil {
			return err
		}
	}
	if err := putFile(filepath.Join(dir, "key"), p.key); err != nil {
		return err
	}
	all := stamps(dir)
	var last list
	if len(all) > 0 {
		last, _ = readList(dir, all[len(all)-1])
	}
	p.mu.Lock()
	seq := p.seq
	p.mu.Unlock()
	epoch, err := p.epoch(last.Seq > seq)
	if err != nil {
		return err
	}
	if last.V == 1 && last.Seq == seq && last.Epoch == epoch {
		return nil
	}
	for try := 0; ; try++ {
		p.mu.Lock()
		l := list{V: 1, Seq: p.seq, Epoch: epoch, Items: []kept{}}
		for _, i := range p.since(0) {
			l.Items = append(l.Items, kept{i, epoch})
		}
		p.mu.Unlock()
		err = nil
		for _, k := range l.Items {
			if k.Gone {
				continue
			}
			if err = place(p.file(k.Item), filepath.Join(dir, "boxes", boxName(k)), k.Size, true); err != nil {
				break
			}
		}
		if os.IsNotExist(err) && try < 8 { // replaced while this was going on: what's done stays done
			continue
		}
		if err != nil {
			return err
		}
		b, _ := json.Marshal(l)
		stamp := now.UTC().Format(stampForm)
		for len(all) > 0 && stamp <= all[len(all)-1] { // never over an older one, also when the clock went back
			t, _ := time.Parse(stampForm, all[len(all)-1])
			stamp = t.Add(time.Second).Format(stampForm)
		}
		return putFile(filepath.Join(dir, "lists", stamp+".json"), b)
	}
}

// spare says which moments can go.
func spare(all []string, now time.Time) (out []string) {
	last := map[string]string{}
	slot := func(s string) string {
		t, err := time.Parse(stampForm, s)
		switch age := now.Sub(t); {
		case err != nil || age < 24*time.Hour:
			return s
		case age < 31*24*time.Hour:
			return s[:8]
		default:
			return s[:6]
		}
	}
	for _, s := range all {
		last[slot(s)] = s // they are in order, so the latest one of a day or month stays
	}
	for i, s := range all {
		if last[slot(s)] != s && i != len(all)-1 {
			out = append(out, s)
		}
	}
	return
}

func thin(dir string, now time.Time) error {
	old := spare(stamps(dir), now)
	if len(old) == 0 {
		return nil
	}
	for _, s := range old {
		if err := os.Remove(filepath.Join(dir, "lists", s+".json")); err != nil {
			return err
		}
	}
	used := map[string]bool{}
	for _, s := range stamps(dir) {
		l, err := readList(dir, s)
		if err != nil {
			return err // then it isn't known what can go, so nothing goes
		}
		for _, k := range l.Items {
			used[boxName(k)] = true
		}
	}
	es, err := os.ReadDir(filepath.Join(dir, "boxes"))
	for _, e := range es {
		if !used[e.Name()] {
			os.Remove(filepath.Join(dir, "boxes", e.Name()))
		}
	}
	return err
}

// each does something for every space in a folder, and goes on when one fails.
func each(dir string, f func(id string) error) (err error) {
	es, e := os.ReadDir(dir)
	if e != nil && !os.IsNotExist(e) {
		return e
	}
	for _, x := range es {
		if goodName.MatchString(x.Name()) {
			err = errors.Join(err, f(x.Name()))
		}
	}
	return
}

func (s *Server) keepAll(now time.Time) error {
	to := s.backups()
	if s.Backup != "" { // another disk: when it isn't there, don't fill the empty place where it belongs
		if _, err := os.Stat(to); err != nil {
			return err
		}
	} else if err := os.MkdirAll(to, 0o700); err != nil {
		return err
	}
	err := each(filepath.Join(s.dir, "spaces"), func(id string) error {
		p, err := s.space(id)
		if err != nil {
			return err
		}
		d := filepath.Join(to, id)
		if err := p.keep(d, now); err != nil {
			return err
		}
		return thin(d, now)
	})
	if err == nil {
		err = putFile(filepath.Join(to, "server-code.txt"), []byte(s.Code))
	}
	return err
}

// goBack brings back everything as it was at a moment. What was made later stays.
func (s *Server) goBack(stamp string) (n int, err error) {
	if !goodStamp.MatchString(stamp) {
		return 0, errors.New("that isn't one of the moments")
	}
	if err := s.keepAll(time.Now()); err != nil {
		return 0, fmt.Errorf("things as they are now couldn't be kept first, so nothing was changed: %w", err)
	}
	from := s.backups()
	err = each(from, func(id string) error {
		at := ""
		for _, x := range stamps(filepath.Join(from, id)) {
			if x <= stamp {
				at = x
			}
		}
		if at == "" {
			return nil
		}
		l, err := readList(filepath.Join(from, id), at)
		if err != nil {
			return err
		}
		p, err := s.space(id)
		if os.IsNotExist(err) { // a new server: the devices still know this space
			p, err = s.again(id, filepath.Join(from, id, "key"), l.Seq)
		}
		if err != nil {
			return err
		}
		m, err := p.back(l, filepath.Join(from, id, "boxes"))
		n += m
		return err
	})
	return
}

func (s *Server) again(id, key string, seq int64) (*Space, error) {
	k, err := os.ReadFile(key)
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(s.dir, "spaces", id)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	if err := putFile(filepath.Join(dir, "key"), k); err != nil {
		return nil, err
	}
	p, err := s.space(id)
	if err == nil {
		p.mu.Lock()
		p.seq = max(p.seq, seq+1_000_000) // past any number a device may have seen after this backup
		p.mu.Unlock()
	}
	return p, err
}

func (p *Space) back(l list, boxes string) (n int, err error) {
	epoch, err := p.epoch(false)
	if err != nil {
		return 0, err
	}
	for _, k := range l.Items {
		if k.Gone {
			continue
		}
		for {
			p.mu.Lock()
			now, had := p.items[k.Name]
			p.mu.Unlock()
			if had && !now.Gone && now.Rev == k.Rev && epoch == k.Epoch {
				break
			}
			tmp := filepath.Join(p.dir, "items", "new-back")
			os.Remove(tmp)
			if e := place(filepath.Join(boxes, boxName(k)), tmp, k.Size, false); e != nil {
				err = errors.Join(err, e) // the others can still come back
				break
			}
			base := int64(0)
			if had && !now.Gone {
				base = now.Rev
			}
			_, e := p.set(Item{Name: k.Name, Size: k.Size, Meta: k.Meta}, base, tmp)
			if e == errChanged {
				continue
			}
			if e != nil {
				return n, errors.Join(err, e)
			}
			n++
			break
		}
	}
	return
}

// State is what the running server tells: to the command line in status.json, and to the devices.
type State struct {
	Backups     string    `json:"backups"`
	BackupAt    time.Time `json:"backupAt"` // the last time everything was safe
	BackupError string    `json:"backupError,omitempty"`
	Restored    string    `json:"restored,omitempty"`
	Library     string    `json:"library,omitempty"`
	Files       int       `json:"files"`
	Unreadable  int       `json:"unreadable"`
	LibError    string    `json:"libraryError,omitempty"`
}

func (s *Server) tell(f func(*State)) {
	s.stateMu.Lock()
	defer s.stateMu.Unlock()
	was := s.state
	f(&s.state)
	if s.state != was {
		b, _ := json.MarshalIndent(s.state, "", " ")
		putFile(filepath.Join(s.dir, "status.json"), b)
	}
}

// ReadState: what a running server told last.
func ReadState(dir string) (s State, err error) {
	b, err := os.ReadFile(filepath.Join(dir, "status.json"))
	if err == nil {
		err = json.Unmarshal(b, &s)
	}
	return
}

// Moments lists every moment that can be gone back to, oldest first.
func Moments(backups string) []string {
	seen := map[string]bool{}
	each(backups, func(id string) error {
		for _, s := range stamps(filepath.Join(backups, id)) {
			seen[s] = true
		}
		return nil
	})
	out := []string{}
	for s := range seen {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

// AskBack asks the running server to go back; a server that's off does it when it starts.
func AskBack(dir, stamp string) error {
	f := filepath.Join(dir, askFile)
	if err := os.WriteFile(f, []byte(stamp), 0o644); err != nil {
		return err
	}
	return os.Chmod(f, 0o644)
}

// care makes the backups for as long as the server runs.
func (s *Server) care(stop <-chan struct{}) {
	s.tell(func(t *State) { *t = State{Backups: s.backups(), Library: s.Library} })
	every := s.every
	if every == 0 {
		every = time.Hour
	}
	next := time.Now()
	for {
		if b, err := os.ReadFile(filepath.Join(s.dir, askFile)); err == nil {
			// taken away first, so that one that goes wrong isn't tried for ever
			if err = os.Remove(filepath.Join(s.dir, askFile)); err == nil {
				n, err := s.goBack(strings.TrimSpace(string(b)))
				said := fmt.Sprintf("%s: %d things brought back", time.Now().Format(time.RFC3339), n)
				if err != nil {
					said += ", with a problem: " + err.Error()
				}
				fmt.Println("Going back.", said)
				s.tell(func(t *State) { t.Restored = said })
				next = time.Now() // so the newest backup is what was brought back, not what was wrong
			}
		}
		if now := time.Now(); !now.Before(next) {
			next = now.Add(every)
			err := s.keepAll(now)
			if err != nil {
				fmt.Println("The backup didn't work:", err)
				next = now.Add(min(every, 5*time.Minute))
			}
			s.tell(func(t *State) {
				if err != nil {
					t.BackupError = err.Error()
				} else {
					t.BackupAt, t.BackupError = now.Round(0), ""
				}
			})
		}
		select {
		case <-stop:
			return
		case <-time.After(time.Second):
		}
	}
}
