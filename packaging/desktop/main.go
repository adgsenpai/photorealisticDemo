// Stillwater embeds a read-only copy of the scene and starts a private app
// window. It uses the installed browser's codecs, security updates and GPU.
package main

import (
	"crypto/sha256"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"strings"
	"time"
)

//go:embed web
var files embed.FS

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		showError(err.Error())
		os.Exit(1)
	}
}

func run() error {
	root, err := fs.Sub(files, "web")
	if err != nil {
		return err
	}
	if len(os.Args) > 1 && os.Args[1] == "--check" {
		data, err := fs.ReadFile(root, "manifest.json")
		if err != nil {
			return err
		}
		checks := map[string]string{}
		if err = json.Unmarshal(data, &checks); err != nil {
			return err
		}
		for name, want := range checks {
			f, err := root.Open(name)
			if err != nil {
				return err
			}
			hash := sha256.New()
			_, err = io.Copy(hash, f)
			f.Close()
			if err != nil {
				return err
			}
			if fmt.Sprintf("%x", hash.Sum(nil)) != want {
				return fmt.Errorf("damaged asset: %s", name)
			}
		}
		fmt.Printf("Verified %d embedded files.\n", len(checks))
		return nil
	}
	browser, args, env, err := browserConfig()
	if err != nil {
		return err
	}
	profile, err := os.MkdirTemp("", "Stillwater-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(profile)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	host := listener.Addr().String()
	origin := "http://" + host
	mime := map[string]string{".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".webp": "image/webp", ".hdr": "application/octet-stream"}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host || (r.Method != "GET" && r.Method != "HEAD") {
			http.NotFound(w, r)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		f, err := root.Open(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		reader, ok := f.(io.ReadSeeker)
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Cache-Control", "private, max-age=86400")
		if t := mime[path.Ext(name)]; t != "" {
			w.Header().Set("Content-Type", t)
		}
		http.ServeContent(w, r, name, time.Time{}, reader)
	})
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	go server.Serve(listener)
	defer server.Close()
	args = append(args, "--user-data-dir="+profile, "--no-first-run", "--no-default-browser-check",
		"--disable-background-mode", "--enable-gpu", "--force-high-performance-gpu",
		"--start-maximized", "--app="+origin+"/forest/index.html")
	cmd := exec.Command(browser, args...)
	cmd.Env = env
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
