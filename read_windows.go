package main

// Reads handwriting with Windows Ink: the recognizers that are part of Windows. Nothing leaves this PC.
// They are reached through Windows' ink objects (InkObj.dll), by name, as a script would.

import (
	"errors"
	"fmt"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	ole32          = windows.NewLazySystemDLL("ole32.dll")
	oleaut32       = windows.NewLazySystemDLL("oleaut32.dll")
	pCoCreate      = ole32.NewProc("CoCreateInstance")
	pFromProgID    = ole32.NewProc("CLSIDFromProgID")
	pUninitialize  = ole32.NewProc("CoUninitialize")
	pVariantClear  = oleaut32.NewProc("VariantClear")
	pArrayNew      = oleaut32.NewProc("SafeArrayCreateVector")
	pArrayPtr      = oleaut32.NewProc("SafeArrayAccessData")
	pArrayDone     = oleaut32.NewProc("SafeArrayUnaccessData")
	pLocaleToLCID  = windows.NewLazySystemDLL("kernel32.dll").NewProc("LocaleNameToLCID")
	iidDispatch    = windows.GUID{Data1: 0x00020400, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	clsRecognizers = "msinkaut.InkRecognizers"
	clsInk         = "msinkaut.InkObject"
)

const (
	vtI4, vtBstr, vtDispatch, vtI4Array = 3, 8, 9, 0x2003

	callMethod, callGet, callPutRef = 1, 2, 8
)

type variant struct {
	vt      uint16
	_       [3]uint16
	val     uintptr
	another uintptr
}

func (v *variant) clear() { pVariantClear.Call(uintptr(unsafe.Pointer(v))) }

type dispatch struct{ vtbl *[7]uintptr }

func (d *dispatch) release() { syscall.SyscallN(d.vtbl[2], uintptr(unsafe.Pointer(d))) }

type dispParams struct {
	args, named  unsafe.Pointer
	nArgs, nName uint32
}

func newObject(name string) (*dispatch, error) {
	var id windows.GUID
	n, _ := windows.UTF16PtrFromString(name)
	if r, _, _ := pFromProgID.Call(uintptr(unsafe.Pointer(n)), uintptr(unsafe.Pointer(&id))); int32(r) < 0 {
		return nil, fmt.Errorf("%s isn't there: %#x", name, uint32(r))
	}
	var d *dispatch
	if r, _, _ := pCoCreate.Call(uintptr(unsafe.Pointer(&id)), 0, 1, uintptr(unsafe.Pointer(&iidDispatch)), uintptr(unsafe.Pointer(&d))); int32(r) < 0 || d == nil {
		return nil, fmt.Errorf("%s: %#x", name, uint32(r))
	}
	return d, nil
}

// call uses a method or a property by its name.
func (d *dispatch) call(kind uint16, name string, args ...variant) (out variant, err error) {
	n, _ := windows.UTF16PtrFromString(name)
	var none windows.GUID
	var id int32
	self := uintptr(unsafe.Pointer(d))
	if r, _, _ := syscall.SyscallN(d.vtbl[5], self, uintptr(unsafe.Pointer(&none)), uintptr(unsafe.Pointer(&n)), 1, 0x400, uintptr(unsafe.Pointer(&id))); int32(r) < 0 {
		return out, fmt.Errorf("%s: %#x", name, uint32(r))
	}
	back := make([]variant, len(args)) // they go in back to front
	for i, a := range args {
		back[len(args)-1-i] = a
	}
	p := dispParams{nArgs: uint32(len(args))}
	if len(back) > 0 {
		p.args = unsafe.Pointer(&back[0])
	}
	put := int32(-3)
	if kind == callPutRef {
		p.named, p.nName = unsafe.Pointer(&put), 1
	}
	r, _, _ := syscall.SyscallN(d.vtbl[6], self, uintptr(id), uintptr(unsafe.Pointer(&none)), 0x400, uintptr(kind), uintptr(unsafe.Pointer(&p)), uintptr(unsafe.Pointer(&out)), 0, 0)
	runtime.KeepAlive(back)
	if int32(r) < 0 {
		return out, fmt.Errorf("%s: %#x", name, uint32(r))
	}
	return out, nil
}

// object is call for things that answer with another object.
func (d *dispatch) object(kind uint16, name string, args ...variant) (*dispatch, error) {
	v, err := d.call(kind, name, args...)
	if err != nil {
		return nil, err
	}
	if v.vt != vtDispatch || v.val == 0 {
		v.clear()
		return nil, errors.New(name + ": nothing there")
	}
	return *(**dispatch)(unsafe.Pointer(&v.val)), nil
}

func number(n int32) variant { return variant{vt: vtI4, val: uintptr(uint32(n))} }

func numbers(ns []int32) (variant, error) {
	a, _, _ := pArrayNew.Call(vtI4, 0, uintptr(len(ns)))
	if a == 0 {
		return variant{}, errors.New("no memory")
	}
	var to *int32
	if r, _, _ := pArrayPtr.Call(a, uintptr(unsafe.Pointer(&to))); int32(r) < 0 {
		return variant{}, errors.New("no memory")
	}
	copy(unsafe.Slice(to, len(ns)), ns)
	pArrayDone.Call(a)
	return variant{vt: vtI4Array, val: a}, nil
}

func lcid(lang string) int32 {
	p, err := windows.UTF16PtrFromString(lang)
	if err != nil {
		return 0
	}
	r, _, _ := pLocaleToLCID.Call(uintptr(unsafe.Pointer(p)), 0)
	return int32(r)
}

// recognizer picks the one for the language, or else for the PC's own language, or else English.
func recognizer(lang string) (*dispatch, error) {
	all, err := newObject(clsRecognizers)
	if err != nil {
		return nil, err
	}
	defer all.release()
	for _, l := range []string{lang, "", "en-US"} { // "" is the PC's own
		var id int32
		if l != "" {
			if id = lcid(l); id == 0 || id == 0x1000 {
				continue
			}
		}
		if r, err := all.object(callMethod, "GetDefaultRecognizer", number(id)); err == nil {
			return r, nil
		}
	}
	return nil, errors.New("Windows has no handwriting recognizer")
}

func onInk[T any](fn func() (T, error)) (T, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if r, _, _ := pCoInitializeEx.Call(0, 0); int32(r) >= 0 {
		defer pUninitialize.Call()
	}
	return fn()
}

func canRead(lang string) bool {
	ok, _ := onInk(func() (bool, error) {
		r, err := recognizer(lang)
		if err != nil {
			return false, err
		}
		r.release()
		return true, nil
	})
	return ok
}

// readLines gives the words of each line of writing.
func readLines(lang string, lines []inkLine) ([]string, error) {
	return onInk(func() ([]string, error) {
		rec, err := recognizer(lang)
		if err != nil {
			return nil, err
		}
		defer rec.release()
		out := make([]string, len(lines))
		for i, l := range lines {
			if out[i], err = readLine(rec, l); err != nil {
				return nil, err
			}
		}
		return out, nil
	})
}

func readLine(rec *dispatch, l inkLine) (string, error) {
	ink, err := newObject(clsInk)
	if err != nil {
		return "", err
	}
	defer ink.release()
	for _, s := range l {
		var ns []int32
		for i := 0; i+2 < len(s); i += 3 { // x, y, time. A page is 1000 wide; Windows counts in 1/100 mm
			ns = append(ns, int32(s[i]*21.6), int32(s[i+1]*21.6))
		}
		if len(ns) == 0 {
			continue
		}
		if len(ns) == 2 { // a dot
			ns = append(ns, ns[0]+1, ns[1])
		}
		a, err := numbers(ns)
		if err != nil {
			return "", err
		}
		v, err := ink.call(callMethod, "CreateStroke", a, variant{})
		a.clear()
		if err != nil {
			return "", err
		}
		v.clear()
	}
	strokes, err := ink.object(callGet, "Strokes")
	if err != nil {
		return "", err
	}
	defer strokes.release()
	c, err := rec.object(callMethod, "CreateRecognizerContext")
	if err != nil {
		return "", err
	}
	defer c.release()
	if _, err = c.call(callPutRef, "Strokes", variant{vt: vtDispatch, val: uintptr(unsafe.Pointer(strokes))}); err != nil {
		return "", err
	}
	if _, err = c.call(callMethod, "EndInkInput"); err != nil {
		return "", err
	}
	var status int32
	res, err := c.object(callMethod, "Recognize", variant{vt: 0x4000 | vtI4, val: uintptr(unsafe.Pointer(&status))})
	if err != nil {
		if status == 0 { // it could make nothing of it
			return "", nil
		}
		return "", err
	}
	defer res.release()
	top, err := res.call(callGet, "TopString")
	if err != nil {
		return "", err
	}
	defer top.clear()
	if top.vt != vtBstr || top.val == 0 {
		return "", nil
	}
	return windows.UTF16PtrToString(*(**uint16)(unsafe.Pointer(&top.val))), nil
}
