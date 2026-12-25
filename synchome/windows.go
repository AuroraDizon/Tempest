//go:build windows

package synchome

import (
	"os/exec"
	"syscall"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func canBeHome() bool { return true }

const runKey, runName = `Software\Microsoft\Windows\CurrentVersion\Run`, "Solless Sync"

func atLogin(program string) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	return k.SetStringValue(runName, `"`+program+`" `+flagName)
}

func notAtLogin() {
	if k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.SET_VALUE); err == nil {
		k.DeleteValue(runName)
		k.Close()
	}
}

// apart: it goes on when the app that started it closes.
func apart(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
}

// allow lets devices on the home network (and Tailscale's) reach the server. Windows asks for
// permission itself. A "no" given to Windows earlier is taken away first, since it would win.
func allow(program string) error {
	args := `/s /c "netsh advfirewall firewall delete rule name=all dir=in program="` + program + `" & ` +
		`netsh advfirewall firewall add rule name="Solless Sync" dir=in action=allow program="` + program + `" profile=any remoteip=localsubnet,100.64.0.0/10"`
	verb, _ := windows.UTF16PtrFromString("runas")
	cmd, _ := windows.UTF16PtrFromString("cmd.exe")
	a, err := windows.UTF16PtrFromString(args)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, verb, cmd, a, nil, windows.SW_HIDE)
}
