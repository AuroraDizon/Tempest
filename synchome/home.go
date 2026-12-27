package synchome

// "Use this PC to sync my devices", the switch in Tempest and Neptune on Windows.
//
// Turned on, a copy of the app that turned it on is put in a folder of its own and runs there without a
// window, as the home server: also when both apps are closed, and again when Windows starts. A copy,
// so the app itself can still be replaced by a newer one, and so Windows asks about its firewall once,
// not once for each app. home.json says whether it should run and which start is the latest one; the
// running copy looks at it and stops when it's no longer meant. So the two apps share one server, and
// either can turn it on or off.
//
// An app does three things: call Run first in main when Asked; call Refresh once when it starts; and
// serve ServeHTTP at /_home and /_find to its own pages only.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Version goes up with every change to this package: a newer app then replaces the running copy.
const Version = "1.2.0"

const flagName = "-sync-home"

type Home struct {
	dir, bin, listen string
	port             int
	mu               sync.Mutex
}

type wish struct {
	On      bool   `json:"on"`
	Start   string `json:"start"` // which start is the latest one
	Version string `json:"version"`
}

// NewHome: the same folder as the program Solless Sync uses on Windows, so one can take over from the
// other. SOLLESS_SYNC_DIR and SOLLESS_SYNC_LISTEN are for tests.
func NewHome() *Home {
	h := &Home{dir: os.Getenv("SOLLESS_SYNC_DIR"), listen: os.Getenv("SOLLESS_SYNC_LISTEN")}
	h.bin = h.dir
	if h.dir == "" {
		c, _ := os.UserConfigDir()
		l, _ := os.UserCacheDir()
		h.dir, h.bin = filepath.Join(c, "Solless Sync"), filepath.Join(l, "Solless Sync")
	}
	if h.listen == "" {
		h.listen = ":47931"
	}
	_, p, _ := net.SplitHostPort(h.listen)
	h.port, _ = strconv.Atoi(p)
	return h
}

// Asked: was this program started to be the home server?
func Asked() bool { return len(os.Args) > 1 && os.Args[1] == flagName }

func (h *Home) program() string {
	n := "Solless Sync"
	if runtime.GOOS == "windows" {
		n += ".exe"
	}
	return filepath.Join(h.bin, n)
}

func (h *Home) read() (w wish) {
	b, _ := os.ReadFile(filepath.Join(h.dir, "home.json"))
	json.Unmarshal(b, &w)
	return
}

func (h *Home) write(w wish) error {
	b, _ := json.Marshal(w)
	f := filepath.Join(h.dir, "home.json")
	err := os.MkdirAll(h.dir, 0o700)
	if err == nil {
		err = os.WriteFile(f+".new", b, 0o600)
	}
	for i := 0; err == nil && i < 20; i++ { // Windows refuses while somebody is reading it
		if err = os.Rename(f+".new", f); err == nil {
			return nil
		}
		time.Sleep(50 * time.Millisecond)
		if i < 19 {
			err = nil
		}
	}
	return err
}

// Run is the home server itself. It returns when it's turned off or a newer start takes its place.
func Run() {
	h := NewHome()
	me := h.read()
	if !me.On {
		return
	}
	stopped := make(chan struct{})
	go func() {
		for missed := 0; missed < 3; time.Sleep(700 * time.Millisecond) {
			if w := h.read(); w.On && w.Start == me.Start {
				missed = 0
			} else {
				missed++ // more than once, in case it was just being written
			}
		}
		close(stopped)
	}()
	go func() {
		for twins := 0; ; {
			ln, err := net.Listen("tcp", h.listen)
			if err != nil { // somebody's there: an older one that's about to stop, or Solless Sync itself. Wait for a turn
				if v, ok := h.hello(); ok && v.Home && v.ID == h.id() && v.Version == Version {
					if twins++; twins > 3 { // the very same as this one, and it's staying
						os.Exit(0)
					}
				}
				time.Sleep(2 * time.Second)
				continue
			}
			// only now: two programs must never keep the same folder at once
			s, err := Open(h.dir)
			if err != nil {
				ln.Close()
				time.Sleep(10 * time.Second)
				continue
			}
			s.home = true
			s.Serve(ln)
			ln.Close()
			time.Sleep(time.Second)
		}
	}()
	<-stopped
}

type hello struct {
	App, Version, ID string
	Home             bool
}

func (h *Home) hello() (v hello, ok bool) {
	c := &http.Client{Timeout: 1500 * time.Millisecond, Transport: &http.Transport{DisableKeepAlives: true}}
	r, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/hello", h.port))
	if err != nil {
		return v, false
	}
	defer r.Body.Close()
	return v, json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&v) == nil && v.App == "solless-sync"
}

func (h *Home) id() string {
	b, err := os.ReadFile(filepath.Join(h.dir, "server-code.txt"))
	if err != nil {
		return ""
	}
	return codeID(strings.TrimSpace(string(b)))
}

// Status is what the apps show.
type Status struct {
	On      bool     `json:"on"`
	Running bool     `json:"running"` // it answers, and it's this one
	Other   bool     `json:"other"`   // something else has its place: another account's, or an older Solless Sync
	Used    bool     `json:"used"`    // devices have been set up with it before
	Address string   `json:"address"` // for this PC itself
	Code    string   `json:"code"`
	Home    []string `json:"home"` // for the other devices
	Away    []string `json:"away"` // Tailscale's: from anywhere
}

func (h *Home) Status() Status {
	s := Status{On: h.read().On, Address: fmt.Sprintf("127.0.0.1:%d", h.port), Home: []string{}, Away: []string{}}
	id := h.id()
	if v, ok := h.hello(); ok {
		s.Running = id != "" && v.ID == id
		s.Other = !s.Running
	}
	es, _ := os.ReadDir(filepath.Join(h.dir, "spaces"))
	s.Used = len(es) > 0
	b, _ := os.ReadFile(filepath.Join(h.dir, "server-code.txt"))
	s.Code = strings.TrimSpace(string(b))
	for _, ip := range Addresses() {
		if Tailscale(ip) {
			s.Away = append(s.Away, ip.String())
		} else {
			s.Home = append(s.Home, ip.String())
		}
	}
	return s
}

// On turns it on, or puts this app's copy in the place of an older one.
func (h *Home) On() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if v, ok := h.hello(); ok && (h.id() == "" || v.ID != h.id()) {
		return errors.New("other")
	}
	me, err := os.Executable()
	if err != nil {
		return err
	}
	b := make([]byte, 8)
	rand.Read(b)
	before := h.read()
	if v, ok := h.hello(); ok && v.Home && before.On && v.Version == Version {
		return nil
	}
	if err := h.write(wish{true, hex.EncodeToString(b), Version}); err != nil {
		return err
	}
	undo := func(err error) error { before.On = false; h.write(before); return err }
	if err := os.MkdirAll(h.bin, 0o700); err != nil {
		return undo(err)
	}
	// an older copy still runs for a moment, and Windows doesn't let its file be replaced until it stops
	for t := time.Now(); ; time.Sleep(250 * time.Millisecond) {
		if err = copyFile(me, h.program()); err == nil {
			break
		}
		if time.Since(t) > 10*time.Second {
			return undo(err)
		}
	}
	if err := atLogin(h.program()); err != nil {
		return undo(err)
	}
	if err := h.start(); err != nil {
		notAtLogin()
		return undo(err)
	}
	for t := time.Now(); time.Since(t) < 10*time.Second; time.Sleep(150 * time.Millisecond) {
		if v, ok := h.hello(); ok && v.ID == h.id() && v.Version == Version {
			return nil
		}
	}
	return errors.New("slow")
}

func (h *Home) start() error {
	c := exec.Command(h.program(), flagName)
	c.Dir = h.bin
	apart(c)
	if err := c.Start(); err != nil {
		return err
	}
	go c.Wait()
	return nil
}

// Off stops it. What it keeps stays, so turning it on again goes on where it was.
func (h *Home) Off() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	w := h.read()
	w.On = false
	if err := h.write(w); err != nil {
		return err
	}
	notAtLogin()
	for i := 0; i < 24; i++ {
		if v, ok := h.hello(); !ok || !v.Home {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	for i := 0; i < 12; i++ { // Windows holds on to it for a moment
		if err := os.Remove(h.program()); err == nil || os.IsNotExist(err) {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	return nil
}

// Refresh is for when an app starts: the server should be running, and not be older than the app.
func (h *Home) Refresh() {
	w := h.read()
	if !w.On {
		return
	}
	if older(w.Version, Version) {
		h.On()
		return
	}
	if _, ok := h.hello(); !ok {
		if h.start() != nil {
			h.On()
		}
	}
}

func older(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := range y {
		m := 0
		if i < len(x) {
			m, _ = strconv.Atoi(x[i])
		}
		if n, _ := strconv.Atoi(y[i]); m != n {
			return m < n
		}
	}
	return false
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to+".new", os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o700)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if e := out.Close(); err == nil {
		err = e
	}
	if err == nil {
		err = os.Rename(to+".new", to)
	}
	if err != nil {
		os.Remove(to + ".new")
	}
	return err
}

// ServeHTTP is for the app's own pages. The app checks first that it's really them asking.
//
//	GET  /_home            Status, with can: is there such a switch here?
//	POST /_home?do=on      also off, and allow (asks Windows to let devices through its firewall)
//	GET  /_find            addresses of the home servers on this network
func (h *Home) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	say := func(v any) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(v)
	}
	if r.URL.Path == "/_find" {
		ctx, stop := context.WithTimeout(r.Context(), 1200*time.Millisecond)
		defer stop()
		say(Find(ctx, h.port))
		return
	}
	var err error
	if r.Method == "POST" {
		switch r.URL.Query().Get("do") {
		case "on":
			err = h.On()
		case "off":
			err = h.Off()
		case "allow":
			err = allow(h.program())
		default:
			err = errors.New("what?")
		}
	}
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	say(struct {
		Can bool `json:"can"`
		Status
	}{canBeHome(), h.Status()})
}
