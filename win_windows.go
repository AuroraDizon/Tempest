package main

// Everything Tempest asks of Windows itself: where Documents is, and its window.

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user32  = windows.NewLazySystemDLL("user32.dll")
	shell32 = windows.NewLazySystemDLL("shell32.dll")

	pEnumWindows    = user32.NewProc("EnumWindows")
	pIsVisible      = user32.NewProc("IsWindowVisible")
	pGetClassName   = user32.NewProc("GetClassNameW")
	pGetWindowText  = user32.NewProc("GetWindowTextW")
	pIsIconic       = user32.NewProc("IsIconic")
	pShowWindow     = user32.NewProc("ShowWindow")
	pSetForeground  = user32.NewProc("SetForegroundWindow")
	pPropertyStore  = shell32.NewProc("SHGetPropertyStoreForWindow")
	pCoInitializeEx = windows.NewLazySystemDLL("ole32.dll").NewProc("CoInitializeEx")
)

func documents() string {
	if d, err := windows.KnownFolderPath(windows.FOLDERID_Documents, 0); err == nil {
		return d
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Documents")
}

// showInFolder opens the folder with the file picked out.
func showInFolder(p string) {
	c := exec.Command("explorer.exe")
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + p + `"`}
	if c.Start() == nil {
		go c.Wait()
	}
}

// ---- windows: Edge (or Chrome) without its toolbars, with a profile of its own

func openWindow(address, profile string) error {
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA")} {
		for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			p := filepath.Join(base, rel)
			if _, err := os.Stat(p); base == "" || err != nil {
				continue
			}
			cmd := exec.Command(p, "--app="+address, "--user-data-dir="+profile, "--no-first-run", "--no-default-browser-check",
				"--disable-sync", "--window-size=1440,920", "--disable-extensions", "--disable-default-apps", "--no-pings", "--disable-breakpad", "--disable-component-update", "--disable-background-networking", "--disable-domain-reliability", "--disable-component-extensions-with-background-pages", "--disable-background-mode",
				"--disable-features=SpareRendererForSitePerProcess,MediaRouter,Translate,OptimizationHints,AutofillServerCommunication,msEdgeShopping,msUndersideButton,EdgeCollections,msEdgeSidebarV2")
			if cmd.Start() == nil {
				go cmd.Wait()
				return nil
			}
		}
	}
	return errors.New("no browser")
}

func showError(msg string) {
	m, _ := windows.UTF16PtrFromString(msg)
	t, _ := windows.UTF16PtrFromString("Tempest")
	windows.MessageBox(0, m, t, windows.MB_ICONERROR)
}

// One shared callback: Windows only allows a program so many of them.
var (
	enumMu    sync.Mutex
	enumVisit func(uintptr)
	enumCB    = syscall.NewCallback(func(h, _ uintptr) uintptr { enumVisit(h); return 1 })
)

// eachWindow visits Tempest's own windows.
func eachWindow(fn func(hwnd uintptr, title string)) {
	enumMu.Lock()
	defer enumMu.Unlock()
	enumVisit = func(h uintptr) {
		if v, _, _ := pIsVisible.Call(h); v == 0 {
			return
		}
		b := make([]uint16, 512)
		pGetClassName.Call(h, uintptr(unsafe.Pointer(&b[0])), 64)
		if windows.UTF16ToString(b) != "Chrome_WidgetWin_1" {
			return
		}
		n, _, _ := pGetWindowText.Call(h, uintptr(unsafe.Pointer(&b[0])), 512)
		if t := windows.UTF16ToString(b[:n]); t == "Tempest" {
			fn(h, t)
		}
	}
	pEnumWindows.Call(enumCB, 0)
}

func bringForward() {
	eachWindow(func(h uintptr, _ string) {
		if r, _, _ := pIsIconic.Call(h); r != 0 {
			pShowWindow.Call(h, 9)
		}
		pSetForeground.Call(h)
	})
}

type guid struct {
	a    uint32
	b, c uint16
	d    [8]byte
}
type propKey struct {
	set guid
	id  uint32
}
type propVariant struct {
	vt         uint16
	r1, r2, r3 uint16
	val, pad   uintptr
}

var (
	iidPropertyStore = guid{0x886d8eeb, 0x8cf2, 0x4446, [8]byte{0x8d, 0x02, 0xcd, 0xba, 0x1d, 0xbd, 0xcf, 0x99}}
	fmtAppUserModel  = guid{0x9F4C2855, 0x9F79, 0x4B39, [8]byte{0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}
)

// nameWindows gives Tempest's windows their own taskbar button and icon; otherwise Windows would
// count them as Edge, or group them with another app made the same way.
func nameWindows() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	go func() {
		runtime.LockOSThread()
		pCoInitializeEx.Call(0, 2)
		done := map[uintptr]bool{}
		for i := 0; ; i++ {
			eachWindow(func(h uintptr, _ string) {
				if !done[h] && tag(h, exe) {
					done[h] = true
				}
			})
			if i%200 == 199 {
				done = map[uintptr]bool{} // forget closed ones
			}
			time.Sleep(time.Second)
		}
	}()
}

func tag(h uintptr, exe string) bool {
	var obj *struct{ vtbl *[8]uintptr }
	if r, _, _ := pPropertyStore.Call(h, uintptr(unsafe.Pointer(&iidPropertyStore)), uintptr(unsafe.Pointer(&obj))); r != 0 || obj == nil {
		return false
	}
	vt, self := obj.vtbl, uintptr(unsafe.Pointer(obj))
	defer syscall.SyscallN(vt[2], self) // Release
	set := func(id uint32, s string) {
		p, _ := windows.UTF16PtrFromString(s)
		k, v := propKey{fmtAppUserModel, id}, propVariant{vt: 31, val: uintptr(unsafe.Pointer(p))}
		syscall.SyscallN(vt[6], self, uintptr(unsafe.Pointer(&k)), uintptr(unsafe.Pointer(&v)))
		runtime.KeepAlive(p)
	}
	set(2, `"`+exe+`"`) // the name, command and icon first: Windows reads them when the ID changes
	set(4, "Tempest")
	set(3, exe+",0")
	set(5, "Tempest.Desktop")
	return true
}
