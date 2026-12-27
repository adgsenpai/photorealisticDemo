package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func browserConfig() (string, []string, []string, error) {
	browser := ""
	for _, name := range []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"} {
		if p, e := exec.LookPath(name); e == nil {
			browser = p
			break
		}
	}
	if browser == "" {
		return "", nil, nil, fmt.Errorf("Install Chrome, Chromium, Edge or Brave to run Stillwater.")
	}
	env := os.Environ()
	args := []string{}
	if _, e := os.Stat("/dev/nvidiactl"); e == nil {
		env = append(env, "__NV_PRIME_RENDER_OFFLOAD=1", "__GLX_VENDOR_LIBRARY_NAME=nvidia", "__VK_LAYER_NV_optimus=NVIDIA_only")
		args = append(args, "--use-angle=gl")
		if os.Getenv("DISPLAY") != "" {
			args = append(args, "--ozone-platform=x11")
		}
	} else if os.Getenv("DRI_PRIME") == "" {
		cards, _ := filepath.Glob("/sys/class/drm/card[0-9]*/device/vendor")
		if len(cards) > 1 {
			for _, card := range cards {
				vendor, _ := os.ReadFile(card)
				if strings.TrimSpace(string(vendor)) == "0x1002" {
					env = append(env, "DRI_PRIME=1002:"+deviceID(card))
					break
				}
			}
		}
	}
	return browser, args, env, nil
}
func deviceID(card string) string {
	id, _ := os.ReadFile(filepath.Join(filepath.Dir(card), "device"))
	return strings.TrimPrefix(strings.TrimSpace(string(id)), "0x")
}
func showError(message string) {
	exec.Command("zenity", "--error", "--title=Stillwater", "--text="+message).Run()
}
