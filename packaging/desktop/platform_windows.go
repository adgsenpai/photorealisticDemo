package main

import (
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

func browserConfig() (string, []string, []string, error) {
	for _, app := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`, `BraveSoftware\Brave-Browser\Application\brave.exe`} {
		for _, key := range []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"} {
			dir := os.Getenv(key)
			if !filepath.IsAbs(dir) {
				continue
			}
			p := filepath.Join(dir, app)
			if st, err := os.Stat(p); err == nil && st.Mode().IsRegular() {
				return p, []string{"--use-angle=d3d11"}, os.Environ(), nil
			}
		}
	}
	return "", nil, nil, fmt.Errorf("Install Microsoft Edge or Google Chrome to run Stillwater.")
}
func showError(msg string) {
	text, _ := syscall.UTF16PtrFromString(msg)
	title, _ := syscall.UTF16PtrFromString("Stillwater")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), 16)
}
