package synchome

// Updates for the Windows apps, from the home server they sync with (apps.go) or from the public releases on
// GitHub, whichever has the newest. The new program is put beside
// this one and checked: its list must be signed, for this app, and newer. It takes this one's place when that's
// asked for, or when the window is closed. If the new one doesn't start, the old one is put back and carries on.
//
// The app serves ServeHTTP at /_update to its own pages, sets Restart, and calls Settle as it closes.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type Fresh struct {
	App, Now, Dir string       // the app's name and version, and its own folder
	Restart       func() error // hands over to the new program; only comes back when that failed
	mu, one       sync.Mutex
	ready, failed string
	busy          atomic.Bool
}

type FreshState struct {
	Now   string `json:"now"`
	Ready string `json:"ready,omitempty"` // this version is waiting
	Error string `json:"error,omitempty"`
}

func NewFresh(app, version, dir string) *Fresh {
	f := &Fresh{App: app, Now: version, Dir: dir}
	go func() { // what the last update left behind; it may still be closing
		if exe, err := ownPath(); err == nil {
			for range 20 {
				if err := os.Remove(exe + ".old"); err == nil || os.IsNotExist(err) {
					return
				}
				time.Sleep(time.Second)
			}
		}
	}()
	return f
}

func ownPath() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if e, err := filepath.EvalSymlinks(exe); err == nil {
		exe = e
	}
	return exe, nil
}

func (f *Fresh) State() FreshState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return FreshState{f.Now, f.ready, f.failed}
}

// Busy: it's being replaced, so it mustn't stop by itself just now.
func (f *Fresh) Busy() bool { return f.busy.Load() }

func (f *Fresh) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" {
		switch q := r.URL.Query(); q.Get("do") {
		case "look":
			err := f.look(r.Context(), q.Get("at"), q.Get("public") != "")
			f.mu.Lock()
			f.failed = ""
			if err != nil {
				f.failed = err.Error()
			}
			f.mu.Unlock()
		case "now":
			if f.State().Ready == "" || f.Restart == nil || !f.busy.CompareAndSwap(false, true) {
				no(w, 409, "There's no update waiting.")
				return
			}
			go func() {
				time.Sleep(400 * time.Millisecond) // for the answer to get there
				err := f.Restart()
				f.mu.Lock()
				os.WriteFile(filepath.Join(f.Dir, "update-failed"), []byte(f.ready), 0o600)
				f.ready, f.failed = "", "The new version didn't start, so this one was put back. "+err.Error()
				f.mu.Unlock()
				f.busy.Store(false)
			}()
		default:
			no(w, 400, "no")
			return
		}
	}
	say(w, 200, f.State())
}

// GitHub is where the public releases are; a fork puts its own here. SOLLESS_RELEASES is for tests.
var GitHub = "https://github.com/AuroraDizon"

// repo is the app's name there, and the name of its files.
var repo = map[string]string{"tempest": "Tempest", "neptune": "Neptune"}

// offer is a version somebody has, and where its program is.
type offer struct {
	list List
	from string
}

func (f *Fresh) home(ctx context.Context, at string) (o offer, bad bool) {
	u, err := url.Parse(at)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" {
		return
	}
	at = u.Scheme + "://" + u.Host + "/v1/apps"
	r, err := fetch(ctx, straight, at)
	if err != nil {
		return // an older server, or none: nothing to say about it
	}
	defer r.Body.Close()
	var all struct{ Apps map[string]signed }
	if json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&all) != nil {
		return
	}
	g, ok := all.Apps[f.App]
	if !ok {
		return
	}
	return f.checked(g, func(string) string { return at + "/" + f.App + "/windows.exe" })
}

// public asks GitHub for the newest release: its file update.json is the signed list.
func (f *Fresh) public(ctx context.Context) (o offer, bad bool) {
	at := GitHub
	if t := os.Getenv("SOLLESS_RELEASES"); t != "" {
		at = t
	}
	at += "/" + repo[f.App] + "/releases/"
	r, err := fetch(ctx, http.DefaultClient, at+"latest/download/update.json")
	if err != nil {
		return // no internet, or a release from before this
	}
	defer r.Body.Close()
	var g signed
	if json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&g) != nil {
		return
	}
	return f.checked(g, func(v string) string { return at + "download/v" + v + "/" + repo[f.App] + ".exe" })
}

func (f *Fresh) checked(g signed, from func(version string) string) (o offer, bad bool) {
	l, err := g.check()
	if err != nil || l.App != f.App {
		return o, true
	}
	return offer{l, from(l.Version)}, false
}

// look asks the home server, if there is one, and GitHub if that's wanted, and fetches the newest.
func (f *Fresh) look(ctx context.Context, at string, public bool) error {
	f.one.Lock()
	defer f.one.Unlock()
	ctx, stop := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Minute)
	defer stop()
	short, done := context.WithTimeout(ctx, 25*time.Second)
	defer done()
	best, bad := f.home(short, at)
	if public {
		o, b := f.public(short)
		if bad = bad || b; o.from != "" && (best.from == "" || Newer(o.list.Version, best.list.Version)) {
			best = o
		}
	}
	if best.from == "" {
		if bad {
			return errors.New("An update was offered that isn't signed by the makers, so it won't be installed.")
		}
		return nil
	}
	l, want := best.list, best.list.Files["windows.exe"]
	ready := f.State().Ready
	if bad, _ := os.ReadFile(filepath.Join(f.Dir, "update-failed")); !Newer(l.Version, f.Now) || want == "" || string(bad) == l.Version || ready != "" && !Newer(l.Version, ready) {
		return nil
	}
	exe, err := ownPath()
	if err != nil {
		return err
	}
	if sumOf(exe+".new") != want { // it may be here already, from last time
		f.mu.Lock()
		f.ready = "" // the older one that was waiting is about to be replaced
		f.mu.Unlock()
		if err := download(ctx, best.from, exe+".new", want); err != nil {
			return err
		}
	}
	f.mu.Lock()
	f.ready = l.Version
	f.mu.Unlock()
	return nil
}

var straight = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func fetch(ctx context.Context, by *http.Client, at string) (*http.Response, error) {
	q, err := http.NewRequestWithContext(ctx, "GET", at, nil)
	if err != nil {
		return nil, err
	}
	r, err := by.Do(q)
	if err == nil && r.StatusCode != 200 {
		r.Body.Close()
		err = errors.New("It answered " + strconv.Itoa(r.StatusCode) + ".")
	}
	return r, err
}

func sumOf(name string) string {
	f, err := os.Open(name)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	io.Copy(h, f)
	return hex.EncodeToString(h.Sum(nil))
}

func download(ctx context.Context, at, to, want string) error {
	r, err := fetch(ctx, http.DefaultClient, at)
	if err != nil {
		return errors.New("The download didn't work. It's tried again later.")
	}
	defer r.Body.Close()
	f, err := os.OpenFile(to, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return errors.New("The app can't change the folder it's in (" + filepath.Dir(to) + "). Move it to a folder of your own.")
	}
	_, err = io.Copy(f, io.LimitReader(r.Body, maxApp))
	if e := f.Close(); err == nil {
		err = e
	}
	if err == nil && sumOf(to) != want {
		err = errors.New("The downloaded file isn't the one that was signed, so it won't be installed.")
	}
	if err != nil {
		os.Remove(to)
	}
	return err
}

func swap(exe string) error {
	os.Remove(exe + ".old")
	if err := os.Rename(exe, exe+".old"); err != nil {
		return err
	}
	if err := os.Rename(exe+".new", exe); err != nil {
		os.Rename(exe+".old", exe)
		return err
	}
	return nil
}

// Settle puts a waiting version in place as the app closes, so the next start is the new one.
func (f *Fresh) Settle() {
	if f.State().Ready != "" {
		if exe, err := ownPath(); err == nil {
			swap(exe)
		}
	}
}

const resume = "SOLLESS_RESUME"

// Resumed: this program takes over from an older one whose window is still open: the port and token it goes on with.
func Resumed() (port int, token string, ok bool) {
	p, t, ok := strings.Cut(os.Getenv(resume), ":")
	os.Unsetenv(resume) // not for the browser
	port, err := strconv.Atoi(p)
	return port, t, ok && err == nil && port > 0 && len(t) > 20
}

// HandOver starts the new program in this one's place. up says whether it answers. The port must be free by then.
func HandOver(port int, token string, up func() bool) error {
	exe, err := ownPath()
	if err != nil {
		return err
	}
	if err := swap(exe); err != nil {
		return err
	}
	c := exec.Command(exe, os.Args[1:]...)
	c.Env = append(os.Environ(), resume+"="+strconv.Itoa(port)+":"+token)
	err = c.Start()
	if err == nil {
		gone := make(chan struct{})
		go func() { c.Wait(); close(gone) }()
		for end := time.After(25 * time.Second); err == nil; {
			select {
			case <-gone:
				err = errors.New("It closed again.")
			case <-end:
				c.Process.Kill()
				<-gone
				err = errors.New("It didn't answer.")
			case <-time.After(250 * time.Millisecond):
				if up() {
					return nil
				}
			}
		}
	}
	os.Remove(exe + ".failed")
	os.Rename(exe, exe+".failed")
	if e := os.Rename(exe+".old", exe); e != nil {
		return e
	}
	os.Remove(exe + ".failed")
	return err
}
