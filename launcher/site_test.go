package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func request(s *site, method, file string) *httptest.ResponseRecorder {
	res := httptest.NewRecorder()
	s.ServeHTTP(res, httptest.NewRequest(method, origin+file, nil))
	return res
}

func put(t *testing.T, dir, path string, data []byte) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, path), data, 0600); err != nil {
		t.Fatal(err)
	}
}

func TestServingOnlyVerifiedAssets(t *testing.T) {
	root := t.TempDir()
	app := filepath.Join(root, "app")
	if err := os.Mkdir(app, 0700); err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for file, data := range map[string]string{"index.html": "TCW", "catalog.json": "[]", "worker.mjs": "worker", "form.ttf": "font", "form-wide.ttf": "wide", "logo.png": "icon"} {
		put(t, app, file, []byte(data))
		files[file] = digest([]byte(data))
	}
	index, _ := json.Marshal(files)
	put(t, root, "app-manifest.json", index)
	put(t, app, "private.trpgchar", []byte("private"))
	s, err := loadSite(root, digest(index))
	if err != nil {
		t.Fatal(err)
	}
	if request(s, "GET", "").Body.String() != "TCW" || request(s, "GET", "worker.mjs").Header().Get("Content-Type") != "text/javascript" {
		t.Fatal("static resources")
	}
	for _, f := range []string{"private.trpgchar", "../app-manifest.json", "app-manifest.json", "mods/", "assets/"} {
		if request(s, "GET", f).Code != 404 {
			t.Fatal(f)
		}
	}
	if request(s, "POST", "").Code != 405 {
		t.Fatal("write allowed")
	}
	put(t, app, "form.ttf", []byte("changed"))
	if _, err := loadSite(root, digest(index)); err == nil {
		t.Fatal("changed assets accepted")
	}
}

func TestCatalogPackageKinds(t *testing.T) {
	for _, kind := range []string{"base", "combination", "extension", "project", "character"} {
		var b bytes.Buffer
		w := zip.NewWriter(&b)
		f, err := w.Create("manifest.json")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write([]byte(`{"kind":"` + kind + `","id":"local","name":"目录项","version":"1.0.0"}`)); err != nil {
			t.Fatal(err)
		}
		if err = w.Close(); err != nil {
			t.Fatal(err)
		}
		p, ok := describe(b.Bytes())
		if ok != (kind == "base" || kind == "extension" || kind == "combination") || ok && p.Kind != kind {
			t.Fatalf("wrong treatment of %s", kind)
		}
	}
}

func TestModDirectory(t *testing.T) {
	s := &site{assets: map[string][]byte{"/catalog.json": []byte("[]")}, dir: t.TempDir()}
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	f, _ := w.Create("manifest.json")
	f.Write([]byte(`{"kind":"base","id":"test","name":"示例","version":"1.0.0","cover":"external.svg"}`))
	w.Close()
	put(t, s.dir, "示例.trpgmod", b.Bytes())
	put(t, s.dir, "重复.trpgmod", b.Bytes())
	put(t, s.dir, "损坏.trpgmod", []byte("bad"))
	put(t, s.dir, "角色.trpgchar", []byte("personal"))
	res := request(s, "GET", "catalog.json")
	var list []preset
	if json.Unmarshal(res.Body.Bytes(), &list) != nil || len(list) != 1 || list[0].Cover != "" || res.Header().Get("X-TCW-Skipped") != "1" {
		t.Fatal(res.Body.String())
	}
	if strings.Contains(res.Body.String(), "personal") || request(s, "GET", "mods/角色.trpgchar").Code != 404 {
		t.Fatal("unexpected file exposed")
	}
	if !bytes.Equal(request(s, "GET", list[0].File).Body.Bytes(), b.Bytes()) {
		t.Fatal("wrong package")
	}
	for _, name := range []string{"示例.trpgmod", "重复.trpgmod"} {
		put(t, s.dir, name, []byte("replaced"))
	}
	if request(s, "GET", list[0].File).Code != 409 {
		t.Fatal("stale link reused")
	}
}
