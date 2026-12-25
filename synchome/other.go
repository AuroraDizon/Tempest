//go:build !windows

package synchome

// On Linux the program Solless Sync does this. These are only so the switch can be tested there.

import (
	"os"
	"os/exec"
	"syscall"
)

func canBeHome() bool              { return os.Getenv("SOLLESS_SYNC_DIR") != "" }
func atLogin(program string) error { return nil }
func notAtLogin()                  {}
func apart(c *exec.Cmd)            { c.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }
func allow(program string) error   { return nil }
