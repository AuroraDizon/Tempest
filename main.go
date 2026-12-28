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

const appVersion = "1.6.0"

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

	// already running? Hand it the files and bring it forward, or give it a window again.
	sesFile := filepath.Join(*dir, "session.json")
	if b, err := os.ReadFile(sesFile); err == nil {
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
	var ln net.Listener
	var err error
	for p := firstPort; p < firstPort+20; p++ {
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
	go http.Serve(ln, a)
	go a.home.Refresh()
	url := a.ticket()
	if *noWindow {
		fmt.Println(url)
		select {}
	}
	if err := openWindow(url, profile); err != nil {
		os.Remove(sesFile)
		stopWith("Tempest couldn't open its window. It needs Microsoft Edge (part of Windows) or Google Chrome.")
	}
	nameWindows()
	// when the last window has been closed for a little while, stop
	for !a.idle(6 * time.Second) {
		time.Sleep(time.Second)
	}
	os.Remove(sesFile)
}

func stopWith(msg string) {
	showError(msg)
	os.Exit(1)
}
