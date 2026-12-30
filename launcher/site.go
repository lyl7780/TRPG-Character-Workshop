package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
)

const address = "127.0.0.1:17321"
const origin = "http://" + address + "/"
const maxPackage = 12_000_000

var manifestDigest string // set by scripts/release.mjs

type site struct {
	assets map[string][]byte
	dir    string
	mu     sync.Mutex
	mods   map[string]string
}

func digest(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func loadSite(dir, expected string) (*site, error) {
	index, err := os.ReadFile(filepath.Join(dir, "app-manifest.json"))
	if err != nil || expected == "" || digest(index) != expected {
		return nil, errors.New("资源清单缺失或与启动器版本不符，请将整个压缩包解压到新目录。")
	}
	var files map[string]string
	if err = json.Unmarshal(index, &files); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(filepath.Join(dir, "app"))
	if err != nil {
		return nil, errors.New("找不到 app 目录，请完整解压后再启动。")
	}
	defer root.Close()
	s := &site{assets: map[string][]byte{}, dir: filepath.Join(dir, "mods")}
	for file, want := range files {
		data, err := root.ReadFile(file)
		if err != nil || digest(data) != want {
			return nil, fmt.Errorf("资源缺失或被修改：app/%s。请重新完整解压。", file)
		}
		s.assets["/"+file] = data
	}
	for _, key := range []string{"/index.html", "/catalog.json", "/form.ttf", "/form-wide.ttf", "/logo.png"} {
		if len(s.assets[key]) == 0 {
			return nil, fmt.Errorf("缺少必要文件 %s", key)
		}
	}
	return s, nil
}

type preset struct {
	Kind        string `json:"kind,omitempty"`
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Version     string `json:"version"`
	Digest      string `json:"digest"`
	File        string `json:"file"`
	Cover       string `json:"cover,omitempty"`
}

func readPackage(dir, name string) ([]byte, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxPackage {
		return nil, errors.New("unsupported file")
	}
	f, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxPackage+1))
	if err != nil || len(data) > maxPackage {
		return nil, errors.New("package read failed")
	}
	return data, nil
}

// Only preview package metadata. The browser runs the regular loader and
// confirms the actual digest before the user can install anything.
func describe(b []byte) (preset, bool) {
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(z.File) > 24 {
		return preset{}, false
	}
	for _, f := range z.File {
		if f.Name != "manifest.json" || f.UncompressedSize64 > 500000 {
			continue
		}
		r, err := f.Open()
		if err != nil {
			break
		}
		defer r.Close()
		buf, err := io.ReadAll(io.LimitReader(r, 500001))
		var meta struct {
			Kind                           string
			ID, Name, Description, Version string
		}
		if err != nil || len(buf) > 500000 || json.Unmarshal(buf, &meta) != nil || (meta.Kind != "base" && meta.Kind != "extension" && meta.Kind != "combination") || meta.ID == "" || meta.Name == "" || meta.Version == "" {
			break
		}
		hash := digest(b)
		return preset{Kind: meta.Kind, ID: meta.ID, Name: meta.Name, Description: meta.Description, Version: meta.Version, Digest: hash, File: "mods/" + hash + ".trpgmod"}, true
	}
	return preset{}, false
}

func (s *site) catalog() ([]byte, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var all []preset
	base := s.assets["/catalog.json"]
	if json.Unmarshal(base, &all) != nil {
		return base, 1
	}
	seen := map[string]bool{}
	for _, m := range all {
		seen[m.Digest] = true
	}
	s.mods = map[string]string{}
	skipped := 0
	files, err := os.ReadDir(s.dir)
	if err != nil && !os.IsNotExist(err) {
		return base, 1
	}
	for _, f := range files {
		if f.IsDir() || !strings.EqualFold(filepath.Ext(f.Name()), ".trpgmod") {
			continue
		}
		b, err := readPackage(s.dir, f.Name())
		if err != nil {
			skipped++
			continue
		}
		m, ok := describe(b)
		if !ok {
			skipped++
			continue
		}
		if seen[m.Digest] {
			continue
		}
		seen[m.Digest] = true
		all = append(all, m)
		s.mods["/"+m.File] = f.Name()
	}
	data, _ := json.Marshal(all)
	return data, skipped
}

var types = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
	".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ttf": "font/ttf",
	".json": "application/json", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8",
	".trpgmod": "application/octet-stream",
}

func (s *site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Host != address {
		http.Error(w, "Invalid host", http.StatusBadRequest)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		w.Header().Set("Allow", "GET, HEAD")
		w.WriteHeader(405)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	file := r.URL.Path
	if file == "/" {
		file = "/index.html"
	}
	data, ok := s.assets[file]
	if file == "/catalog.json" {
		var skipped int
		data, skipped = s.catalog()
		if skipped > 0 {
			w.Header().Set("X-TCW-Skipped", fmt.Sprint(skipped))
		}
	} else if !ok && strings.HasPrefix(file, "/mods/") {
		s.mu.Lock()
		name, found := s.mods[file]
		s.mu.Unlock()
		if found {
			var err error
			data, err = readPackage(s.dir, name)
			if err != nil || file != "/mods/"+digest(data)+".trpgmod" {
				http.Error(w, "Package changed", 409)
				return
			}
			ok = true
		}
	}
	if !ok {
		http.NotFound(w, r)
		return
	}
	mime := types[path.Ext(file)]
	if mime == "" {
		mime = "application/octet-stream"
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", fmt.Sprint(len(data)))
	if r.Method == "GET" {
		_, _ = w.Write(data)
	}
}
