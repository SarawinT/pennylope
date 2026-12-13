// Package web embeds the browser app.
//
// The app is written in TypeScript (src/) and built into static/ by esbuild: run `make` (or
// `cd web && npm run build`) before `go build`. static/ also holds the hand-written files
// (index.html, style.css, icons).
package web

import (
	"embed"
	"regexp"
)

//go:embed static
var Static embed.FS

//go:embed src/version.ts
var versionSrc []byte

// Version is read from src/version.ts, so the PC and the browser app share one version number.
var Version = func() string {
	m := regexp.MustCompile(`VERSION\s*=\s*'([^']+)'`).FindSubmatch(versionSrc)
	if m == nil {
		return "dev"
	}
	return string(m[1])
}()
