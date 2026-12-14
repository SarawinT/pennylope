// Command pennylope is a personal finance manager: a web app (installable PWA)
// with offline sync between devices and an MCP server for AI assistants.
package main

import (
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"

	"pennylope/internal/desktop"
	"pennylope/internal/importer"
	"pennylope/internal/mcp"
	"pennylope/internal/server"
	"pennylope/internal/store"
	"pennylope/web"
)

var version = web.Version

func usage() {
	fmt.Fprintf(os.Stderr, `pennylope %s — personal finance manager

Usage:
  pennylope [serve] [-http :8080] [-https :8443]   run the web app + sync hub
  pennylope import <moneylover.csv>                 import a Money Lover CSV export
  pennylope app [-hidden]                           desktop app: server + app window + tray icon
  pennylope install [-autostart]                    add Pennylope to the app menu (Linux)
  pennylope uninstall                               remove the app menu entry (keeps data)
  pennylope mcp                                     MCP server on stdio (for Claude)
  pennylope token                                   print the phone pairing token

Global flag: -dir <path>  data directory (default %s, or $PENNYLOPE_DIR)
`, version, store.DefaultDir())
}

func main() {
	log.SetFlags(log.Ltime)
	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 && args[0] != "" && args[0][0] != '-' {
		cmd, args = args[0], args[1:]
	}
	fl := flag.NewFlagSet(cmd, flag.ExitOnError)
	fl.Usage = usage
	dir := fl.String("dir", store.DefaultDir(), "data directory")
	httpAddr := fl.String("http", ":8080", "HTTP listen address (full app on localhost; CA download + redirect for LAN)")
	httpsAddr := fl.String("https", ":8443", "HTTPS listen address for phones on the LAN (empty disables)")
	hidden := fl.Bool("hidden", false, "app: start in the tray without opening a window")
	autostart := fl.Bool("autostart", false, "install: also start in the tray at login")
	fl.Parse(args)

	openStore := func() *store.Store {
		s, err := store.Open(store.DBPath(*dir))
		if err != nil {
			log.Fatal(err)
		}
		return s
	}

	newServer := func(s *store.Store) *server.Server {
		static, _ := fs.Sub(web.Static, "static")
		if d := store.Env("STATIC"); d != "" { // development: serve UI files from disk
			static = os.DirFS(d)
		}
		srv, err := server.New(server.Config{Dir: *dir, HTTPAddr: *httpAddr, HTTPSAddr: *httpsAddr, Version: version, Static: static}, s)
		if err != nil {
			log.Fatal(err)
		}
		return srv
	}

	switch cmd {
	case "serve":
		s := openStore()
		defer s.Close()
		log.Fatal(newServer(s).Run())
	case "app":
		if err := os.MkdirAll(*dir, 0o700); err == nil {
			if f, err := os.OpenFile(filepath.Join(*dir, "pennylope.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600); err == nil {
				log.SetOutput(io.MultiWriter(os.Stderr, f))
			}
		}
		url := "http://127.0.0.1" + portOnly(*httpAddr) + "/"
		var s *store.Store
		var srv *server.Server
		start := func() (<-chan error, error) {
			s = openStore()
			srv = newServer(s)
			return srv.Start()
		}
		show := func(route string) {
			if srv != nil {
				srv.Show(route)
			}
		}
		icon, _ := web.Static.ReadFile("static/icons/tray.png") // monochrome, like the other panel icons
		err := desktop.Run(desktop.Options{URL: url, DataDir: *dir, Icon: icon, Start: start, Hidden: *hidden, Show: show})
		if s != nil {
			s.Close()
		}
		if err != nil {
			log.Fatal(err)
		}
	case "install":
		icon, _ := web.Static.ReadFile("static/icons/icon-512.png")
		dst, err := desktop.Install(icon, *autostart)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("Installed %s\nPennylope is now in your application menu.\n", dst)
		if *autostart || desktop.AutostartEnabled() {
			fmt.Println("It will also start in the tray when you log in.")
		}
	case "uninstall":
		desktop.Uninstall()
	case "import":
		if fl.NArg() != 1 {
			usage()
			os.Exit(2)
		}
		f, err := os.Open(fl.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		defer f.Close()
		rows, err := importer.Parse(f)
		if err != nil {
			log.Fatal(err)
		}
		s := openStore()
		defer s.Close()
		res, err := importer.Import(s, rows)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("rows %d, added %d, already present %d, new accounts %d, new categories %d\n",
			res.Rows, res.Added, res.Skipped, res.Accounts, res.Categories)
	case "mcp":
		log.SetOutput(os.Stderr)
		s := openStore()
		defer s.Close()
		m := &mcp.Server{Store: s, Version: version}
		if err := m.ServeStdio(os.Stdin, os.Stdout); err != nil {
			log.Fatal(err)
		}
	case "token":
		t, err := server.LoadToken(*dir)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println(t)
	default:
		usage()
		os.Exit(2)
	}
}

func portOnly(addr string) string {
	for i := len(addr) - 1; i >= 0; i-- {
		if addr[i] == ':' {
			return addr[i:]
		}
	}
	return ":" + addr
}
