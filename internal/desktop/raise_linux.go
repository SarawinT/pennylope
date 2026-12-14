package desktop

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/godbus/dbus/v5"
)

// windowTitle is the app window's title (index.html's <title>, which the app never changes). A Pennylope
// tab in an ordinary browser window is titled "Pennylope - Google Chrome" and so never matches.
const windowTitle = "Pennylope"

// raiseWindow brings an app window that is already open to the front (un-minimising it), and reports
// whether it did. Starting the browser again would open a second window instead: Chrome always opens a
// new one for --app.
func raiseWindow(dataDir string) bool {
	if !profileRunning(filepath.Join(dataDir, "window-profile")) {
		return false
	}
	return raiseKWin() || raiseX11()
}

// profileRunning reports whether a browser is running on the app window's own profile.
func profileRunning(profile string) bool {
	want := []byte("--user-data-dir=" + profile)
	procs, _ := filepath.Glob("/proc/[0-9]*/cmdline")
	for _, p := range procs {
		b, err := os.ReadFile(p)
		if err != nil || !bytes.Contains(b, want) {
			continue
		}
		helper := false // renderer, GPU, zygote… processes carry --type=
		for _, arg := range bytes.Split(b, []byte{0}) {
			if bytes.HasPrefix(arg, []byte("--type=")) {
				helper = true
				break
			}
		}
		if !helper {
			return true
		}
	}
	return false
}

// raiseKWin asks KDE's window manager, through the window search it offers KRunner, to activate the
// app window. Wayland lets no other program raise a window, so this is the way on Plasma.
func raiseKWin() bool {
	conn, err := dbus.ConnectSessionBus()
	if err != nil {
		return false
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	runner := conn.Object("org.kde.KWin", "/WindowsRunner")
	var matches []struct {
		ID, Text, Icon string
		Type           int32
		Relevance      float64
		Props          map[string]dbus.Variant
	}
	if runner.CallWithContext(ctx, "org.kde.krunner1.Match", 0, windowTitle).Store(&matches) != nil {
		return false
	}
	for _, m := range matches {
		if m.Text == windowTitle {
			return runner.CallWithContext(ctx, "org.kde.krunner1.Run", 0, m.ID, "").Err == nil
		}
	}
	return false
}

// raiseX11 activates the window by its class (Chrome honours --class on X11) when wmctrl is installed.
func raiseX11() bool {
	if os.Getenv("WAYLAND_DISPLAY") != "" || os.Getenv("DISPLAY") == "" {
		return false
	}
	p, err := exec.LookPath("wmctrl")
	return err == nil && exec.Command(p, "-x", "-a", "pennylope").Run() == nil
}
