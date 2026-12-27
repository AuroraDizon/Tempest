package synchome

// How devices find the home server by themselves: a device calls out on the home network, and the
// server answers with its port. Nobody has to type an address, and it may change.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	call   = "solless-sync?"
	answer = "solless-sync! " // and the port
)

// Serve runs the server on ln, and answers devices that look for it.
func (s *Server) Serve(ln net.Listener) error {
	if a, ok := ln.Addr().(*net.TCPAddr); ok {
		ip := a.IP
		if ip.IsUnspecified() {
			ip = nil
		}
		// without it everything still works, with the address typed by hand
		if c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip, Port: a.Port}); err == nil {
			defer c.Close()
			go answers(c, a.Port)
		}
	}
	stop := make(chan struct{})
	defer close(stop)
	go s.care(stop)
	srv := &http.Server{Handler: s, ReadHeaderTimeout: 15 * time.Second, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 64 << 10}
	return srv.Serve(ln)
}

func answers(c *net.UDPConn, port int) {
	b := make([]byte, 64)
	for {
		n, from, err := c.ReadFromUDP(b)
		if err != nil {
			if strings.Contains(err.Error(), "use of closed") {
				return
			}
			time.Sleep(100 * time.Millisecond) // Windows reports a caller that has gone as an error here
			continue
		}
		if string(b[:n]) == call {
			c.WriteToUDP([]byte(answer+strconv.Itoa(port)), from)
		}
	}
}

// Find asks the home network for servers, for as long as ctx lasts: "192.168.1.20:47931".
func Find(ctx context.Context, port int) []string {
	out := []string{}
	c, err := net.ListenUDP("udp4", nil)
	if err != nil {
		return out
	}
	defer c.Close()
	go func() {
		to := []net.IP{net.IPv4bcast, net.IPv4(127, 0, 0, 1)}
		eachAddress(func(_ string, n *net.IPNet) {
			ip, m := n.IP.To4(), n.Mask
			if len(m) == 4 && !Tailscale(ip) {
				to = append(to, net.IPv4(ip[0]|^m[0], ip[1]|^m[1], ip[2]|^m[2], ip[3]|^m[3]))
			}
		})
		for i := 0; i < 3 && ctx.Err() == nil; i++ { // such a call can get lost
			for _, ip := range to {
				c.WriteToUDP([]byte(call), &net.UDPAddr{IP: ip, Port: port})
			}
			time.Sleep(250 * time.Millisecond)
		}
	}()
	if d, ok := ctx.Deadline(); ok {
		c.SetReadDeadline(d)
	}
	seen, b := map[string]bool{}, make([]byte, 64)
	for ctx.Err() == nil {
		n, from, err := c.ReadFromUDP(b)
		if err != nil {
			if e, ok := err.(net.Error); ok && e.Timeout() {
				break
			}
			time.Sleep(20 * time.Millisecond)
			continue
		}
		p, ok := strings.CutPrefix(string(b[:n]), answer)
		if v, err := strconv.Atoi(p); !ok || err != nil || v < 1 || v > 65535 {
			continue
		}
		if at := net.JoinHostPort(from.IP.String(), p); !seen[at] {
			seen[at] = true
			out = append(out, at)
		}
	}
	return out
}

func eachAddress(fn func(name string, n *net.IPNet)) {
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 || inside(i.Name) {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			if n, ok := a.(*net.IPNet); ok {
				if ip := n.IP.To4(); ip != nil && !ip.IsLinkLocalUnicast() {
					fn(i.Name, n)
				}
			}
		}
	}
}

// inside: networks that only exist within this computer
func inside(name string) bool {
	for _, p := range []string{"docker", "br-", "veth", "virbr", "vEthernet", "VirtualBox", "VMware"} {
		if strings.HasPrefix(name, p) {
			return true
		}
	}
	return false
}

func Tailscale(ip net.IP) bool { ip = ip.To4(); return ip != nil && ip[0] == 100 && ip[1]&0xc0 == 64 }

// Addresses are this computer's own, the one it reaches the world with first and Tailscale's last.
func Addresses() (out []net.IP) {
	eachAddress(func(_ string, n *net.IPNet) { out = append(out, n.IP.To4()) })
	var main net.IP
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil { // sends nothing
		main = c.LocalAddr().(*net.UDPAddr).IP
		c.Close()
	}
	rank := func(ip net.IP) int {
		switch {
		case Tailscale(ip):
			return 2
		case ip.Equal(main):
			return 0
		}
		return 1
	}
	sort.SliceStable(out, func(a, b int) bool { return rank(out[a]) < rank(out[b]) })
	return
}

// newCode is 80 bits, so it can't be guessed; without 0, 1, 8 and 9, which look like letters
func newCode() string {
	b := make([]byte, 10)
	rand.Read(b)
	s := base32.StdEncoding.EncodeToString(b)
	return s[:4] + "-" + s[4:8] + "-" + s[8:12] + "-" + s[12:]
}

// codeID tells servers apart without giving the code away.
func codeID(code string) string {
	h := sha256.Sum256([]byte("solless-sync id\n" + code))
	return hex.EncodeToString(h[:8])
}
