package main

import (
	"bufio"
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

// Windows x64, Unicode Win32 ABI. Keep the message pump on the creating thread.
var user = syscall.NewLazyDLL("user32.dll")
var shell = syscall.NewLazyDLL("shell32.dll")
var notify = shell.NewProc("Shell_NotifyIconW")
var post = user.NewProc("PostMessageW")

const title = "TRPG 车卡工坊"
const trayEvent = 0x8001
const reopen = 0x8002
const closeWindow = 0x0010

type windowClass struct {
	size, style                        uint32
	proc                               uintptr
	classExtra, windowExtra            int32
	instance, icon, cursor, background uintptr
	menu, name                         *uint16
	smallIcon                          uintptr
}
type notification struct {
	size                uint32
	window              uintptr
	id, flags, callback uint32
	icon                uintptr
	tip                 [128]uint16
	state, stateMask    uint32
	info                [256]uint16
	timeout             uint32
	heading             [64]uint16
	infoFlags           uint32
	guid                [16]byte
	balloonIcon         uintptr
}
type point struct{ x, y int32 }
type message struct {
	window         uintptr
	id             uint32
	wparam, lparam uintptr
	time           uint32
	cursor         point
	private        uint32
}

func wide(s string) *uint16   { p, _ := syscall.UTF16PtrFromString(s); return p }
func ptr[T any](v *T) uintptr { return uintptr(unsafe.Pointer(v)) }

var automation bool
var dir string
var icon notification
var created uintptr

func warn(s string) {
	if automation {
		fmt.Fprintln(os.Stderr, s)
		return
	}
	user.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(wide(s))), uintptr(unsafe.Pointer(wide(title))), 0x10030)
}

func open(item string) {
	if automation {
		fmt.Println("OPEN", item)
		return
	}
	result, _, _ := shell.NewProc("ShellExecuteW").Call(0, 0, uintptr(unsafe.Pointer(wide(item))), 0, 0, 1)
	if result <= 32 {
		warn("无法自动打开，请手动打开 " + item)
	}
}

func menu(hwnd uintptr) {
	p, _, _ := user.NewProc("CreatePopupMenu").Call()
	defer user.NewProc("DestroyMenu").Call(p)
	for i, label := range []string{"打开工坊", "角色仓库与备份", "打开 MOD 目录", "使用与更新说明", "退出工坊"} {
		user.NewProc("AppendMenuW").Call(p, 0, uintptr(i+1), uintptr(unsafe.Pointer(wide(label))))
	}
	var cursor point
	user.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&cursor)))
	user.NewProc("SetForegroundWindow").Call(hwnd)
	id, _, _ := user.NewProc("TrackPopupMenu").Call(p, 0x102, uintptr(cursor.x), uintptr(cursor.y), 0, hwnd, 0)
	post.Call(hwnd, 0, 0, 0)
	switch id {
	case 1:
		open(origin)
	case 2:
		open(origin + "#/characters")
	case 3:
		open(filepath.Join(dir, "mods"))
	case 4:
		open(filepath.Join(dir, "使用说明.txt"))
	case 5:
		post.Call(hwnd, closeWindow, 0, 0)
	}
}

func wndProc(hwnd, msg, w, l uintptr) uintptr {
	switch msg {
	case reopen:
		open(origin)
	case trayEvent:
		switch l {
		case 0x203:
			open(origin) // WM_LBUTTONDBLCLK
		case 0x205:
			menu(hwnd) // WM_RBUTTONUP
		}
	case closeWindow:
		user.NewProc("DestroyWindow").Call(hwnd)
	case 2: // WM_DESTROY
		user.NewProc("PostQuitMessage").Call(0)
	default:
		if created != 0 && msg == created {
			notify.Call(0, ptr(&icon))
			return 0
		}
		result, _, _ := user.NewProc("DefWindowProcW").Call(hwnd, msg, w, l)
		return result
	}
	return 0
}

func run() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	dir = filepath.Dir(exe)
	className := wide("TCW.Portable." + manifestDigest + "." + digest([]byte(dir)))
	previous, _, _ := user.NewProc("FindWindowW").Call(uintptr(unsafe.Pointer(className)), 0)
	if previous != 0 {
		// Only the existing launcher may open its own window. Never navigate
		// directly to an already occupied port.
		if !automation {
			post.Call(previous, reopen, 0, 0)
		}
		fmt.Println("REUSED")
		return nil
	}
	s, err := loadSite(dir, manifestDigest)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		return fmt.Errorf("无法使用固定地址 %s\n端口 17321 可能已被占用。请先退出其他版本的工坊或释放端口再试。为保留原浏览器存档，工坊不会切换地址。\n%w", origin, err)
	}
	defer listener.Close()
	instance, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	wc := windowClass{proc: syscall.NewCallback(wndProc), instance: instance, name: className}
	wc.size = uint32(unsafe.Sizeof(wc))
	registered, _, err := user.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc)))
	if registered == 0 {
		return err
	}
	hwnd, _, err := user.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(wide(title))), 0, 0, 0, 0, 0, 0, 0, instance, 0)
	if hwnd == 0 {
		return err
	}
	if !automation || (len(os.Args) > 2 && os.Args[2] == "--tray") {
		created, _, _ = user.NewProc("RegisterWindowMessageW").Call(uintptr(unsafe.Pointer(wide("TaskbarCreated"))))
		png := s.assets["/logo.png"]
		image, _, _ := user.NewProc("CreateIconFromResourceEx").Call(uintptr(unsafe.Pointer(&png[0])), uintptr(len(png)), 1, 0x30000, 32, 32, 0)
		if image == 0 {
			image, _, _ = user.NewProc("LoadIconW").Call(0, 32512)
		}
		icon = notification{window: hwnd, id: 1, flags: 7, callback: trayEvent, icon: image}
		icon.size = uint32(unsafe.Sizeof(icon))
		copy(icon.tip[:], syscall.StringToUTF16(title+" · 双击打开，右键退出"))
		ok, _, _ := notify.Call(0, ptr(&icon))
		if ok == 0 {
			return fmt.Errorf("无法创建系统托盘图标，请在 Windows 桌面会话中启动。")
		}
		defer notify.Call(2, ptr(&icon))
	}
	server := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	done := make(chan error, 1)
	go func() {
		err := server.Serve(listener)
		done <- err
		if err != http.ErrServerClosed {
			post.Call(hwnd, closeWindow, 0, 0)
		}
	}()
	if automation {
		fmt.Println("READY", origin)
		go func() { _, _ = bufio.NewReader(os.Stdin).ReadString('\n'); post.Call(hwnd, closeWindow, 0, 0) }()
	} else {
		open(origin)
	}
	var m message
	get := user.NewProc("GetMessageW")
	dispatch := user.NewProc("DispatchMessageW")
	for {
		n, _, _ := get.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(n) <= 0 {
			break
		}
		dispatch.Call(uintptr(unsafe.Pointer(&m)))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = server.Shutdown(ctx)
	if err := <-done; err != http.ErrServerClosed {
		return err
	}
	return nil
}
func main() {
	runtime.LockOSThread()
	automation = len(os.Args) > 1 && os.Args[1] == "--stdio"
	if err := run(); err != nil {
		warn(err.Error())
		os.Exit(1)
	}
}
