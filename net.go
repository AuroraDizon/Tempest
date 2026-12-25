package main

// The way from Tempest's window to the home server: a page may not ask another computer itself.

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

var away = &http.Client{
	Transport: &http.Transport{DialContext: (&net.Dialer{Timeout: 5 * time.Second}).DialContext, MaxIdleConnsPerHost: 6, IdleConnTimeout: 90 * time.Second, DisableCompression: true},
	// a home server doesn't send anyone elsewhere
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// syncAddress: only a sync server's own addresses, whatever the page asks for.
func syncAddress(s string) bool {
	u, err := url.Parse(s)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" && (u.Path == "/hello" || strings.HasPrefix(u.Path, "/v1/"))
}

func (a *App) net(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if r.Method != "POST" || !syncAddress(q.Get("u")) {
		http.Error(w, "bad address", 400)
		return
	}
	ms, _ := strconv.Atoi(q.Get("t"))
	req, err := http.NewRequestWithContext(r.Context(), q.Get("m"), q.Get("u"), r.Body)
	if err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	req.ContentLength = r.ContentLength
	if r.ContentLength == 0 {
		req.Body = nil
	}
	var h map[string]string
	json.Unmarshal([]byte(r.Header.Get("X-Send")), &h)
	for k, v := range h {
		req.Header.Set(k, v)
	}
	c := *away
	c.Timeout = time.Duration(min(max(ms, 1000), 600000)) * time.Millisecond
	res, err := c.Do(req)
	if err != nil {
		http.Error(w, "nothing answers", 502)
		return
	}
	defer res.Body.Close()
	got := map[string]string{}
	for k := range res.Header {
		got[strings.ToLower(k)] = res.Header.Get(k)
	}
	b, _ := json.Marshal(got)
	w.Header().Set("X-Got", string(b))
	w.Header().Set("X-Status", strconv.Itoa(res.StatusCode))
	if res.ContentLength >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(res.ContentLength, 10))
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	if _, err := io.Copy(w, res.Body); err != nil {
		panic(http.ErrAbortHandler) // cut short: the page must not take it for the whole
	}
}
