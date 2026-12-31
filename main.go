// Tempest for Windows: a PDF notebook. The pages in web/ are the same as in the Android app; this
// program keeps their files and shows them in a window of its own.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"tempest/synchome"
)

const appVersion = "1.7.2"

const firstPort = 47921

type session struct {
	Port  int    `json:"port"`
	Token string `json:"token"`
}

func main() {
	if synchome.Asked() { // not to show a window, but to be the home server
		synchome.Run()
		return
	}
	dir := flag.String("data", "", "folder to keep notebooks in")
	copies := flag.String("copies", "", "folder for the ordinary PDF copies")
	noWindow := flag.Bool("no-window", false, "don't open a window; print its address (for testing)")
	flag.Parse()
	own := *dir == ""
	if own {
		c, err := os.UserConfigDir()
		if err != nil {
			stopWith("Tempest couldn't find where Windows keeps settings. " + err.Error())
		}
		*dir = filepath.Join(c, "Tempest")
	}
	if *copies == "" {
		*copies = filepath.Join(documents(), "Tempest")
	}
	if err := os.MkdirAll(*dir, 0o700); err != nil {
		stopWith("Tempest couldn't make the folder for its notebooks. " + err.Error())
	}
	profile := filepath.Join(*dir, "window")
	if c, err := os.UserCacheDir(); err == nil && own {
		profile = filepath.Join(c, "Tempest", "window")
	}
	var files []string // dropped on Tempest's icon, or "Open with"
	for _, f := range flag.Args() {
		if p, err := filepath.Abs(f); err == nil {
			files = append(files, p)
		}
	}

	port, token, resumed := synchome.Resumed() // an update: the older one's window is still open
	if resumed {
		files = nil // it has them already
	}

	// already running? Hand it the files and bring it forward, or give it a window again.
	sesFile := filepath.Join(*dir, "session.json")
	if b, err := os.ReadFile(sesFile); err == nil && !resumed {
		var s session
		if json.Unmarshal(b, &s) == nil && s.Port > 0 {
			if v, ok := s.ping(files); ok {
				if v.Open {
					bringForward()
				} else if !*noWindow {
					openWindow(v.URL, profile)
				}
				return
			}
		}
	}

	a := newApp(*dir, *copies)
	a.addIncoming(files)
	a.updates = synchome.NewFresh("tempest", appVersion, *dir)
	var ln net.Listener
	var err error
	if resumed {
		a.port, a.token = port, token
		ln, err = again(port)
	}
	for p := firstPort; p < firstPort+20 && !resumed; p++ {
		if ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p)); err == nil {
			a.port = p
			break
		}
	}
	if ln == nil {
		stopWith("Tempest couldn't start. " + err.Error())
	}
	b, _ := json.Marshal(session{a.port, a.token})
	os.WriteFile(sesFile, b, 0o600)
	srv := &http.Server{Handler: a}
	go srv.Serve(ln)
	a.updates.Restart = func() error {
		srv.Close()
		err := synchome.HandOver(a.port, a.token, func() bool { _, ok := (session{a.port, a.token}).ping(nil); return ok })
		if err == nil {
			os.Exit(0)
		}
		ln, e := again(a.port) // the new one didn't start: carry on
		if e != nil {
			stopWith("Tempest couldn't go on after an update. Open it again.")
		}
		srv = &http.Server{Handler: a}
		go srv.Serve(ln)
		os.WriteFile(sesFile, b, 0o600)
		a.mu.Lock()
		a.seen = time.Now().Add(time.Minute)
		a.mu.Unlock()
		return err
	}
	go a.home.Refresh()
	url := a.ticket()
	if *noWindow {
		fmt.Println(url)
		select {}
	}
	if resumed {
		// its window finds this one by itself
	} else if err := openWindow(url, profile); err != nil {
		os.Remove(sesFile)
		stopWith("Tempest couldn't open its window. It needs Microsoft Edge (part of Windows) or Google Chrome.")
	}
	nameWindows()
	// when the last window has been closed for a little while, stop
	for a.updates.Busy() || !a.idle(6*time.Second) {
		time.Sleep(time.Second)
	}
	os.Remove(sesFile)
	a.updates.Settle()
}

// again takes a port that was just given up.
func again(port int) (ln net.Listener, err error) {
	for range 60 {
		if ln, err = net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port)); err == nil {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
	return
}

func stopWith(msg string) {
	showError(msg)
	os.Exit(1)
}
