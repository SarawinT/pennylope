// Package desktop runs Pennylope as a desktop app: the server runs inside the
// process, the UI opens in its own app window (Chromium-family browser in
// --app mode), and a tray icon keeps the sync hub alive after the window is
// closed so the phone can still sync.
package desktop

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"fyne.io/systray"
)

// Options configure the desktop app.
type Options struct {
	URL     string // local app URL, e.g. http://127.0.0.1:8080/
	DataDir string // for the browser profile
	Icon    []byte // PNG for the tray
	Start   func() (<-chan error, error)
	Hidden  bool               // start in the tray without opening the window (login autostart)
	Show    func(route string) // switch an open app window to a page, e.g. "#/settings"
}

// AlreadyRunning reports whether a Pennylope server answers at url.
func AlreadyRunning(url string) bool {
	c := http.Client{Timeout: 800 * time.Millisecond}
	r, err := c.Get(url + "api/info")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	var info struct{ Device string }
	return json.NewDecoder(r.Body).Decode(&info) == nil && info.Device != ""
}

// Run starts the server, opens the window and shows the tray icon. It blocks
// until the user chooses Quit.
func Run(o Options) error {
	if AlreadyRunning(o.URL) {
		if !o.Hidden {
			OpenWindow(o.URL, o.DataDir)
		}
		return nil
	}
	errc, err := o.Start()
	if err != nil {
		notify("Pennylope could not start", err.Error())
		return err
	}
	go func() {
		if err := <-errc; err != nil {
			log.Printf("server stopped: %v", err)
			notify("Pennylope stopped", err.Error())
			systray.Quit()
		}
	}()
	if !o.Hidden {
		OpenWindow(o.URL, o.DataDir)
	}
	systray.Run(func() { onReady(o) }, func() {})
	return nil
}

func onReady(o Options) {
	systray.SetIcon(o.Icon)
	systray.SetTitle("Pennylope")
	systray.SetTooltip("Pennylope — running, phone sync available")
	mOpen := systray.AddMenuItem("Open Pennylope", "Open the app window")
	mPair := systray.AddMenuItem("Pair a phone…", "Show the phone pairing QR code")
	systray.AddSeparator()
	mAuto := systray.AddMenuItemCheckbox("Start when I log in", "Run in the tray after login so the phone can always sync", AutostartEnabled())
	systray.AddSeparator()
	mQuit := systray.AddMenuItem("Quit", "Stop the app and phone sync")
	systray.SetOnTapped(func() { OpenWindow(o.URL, o.DataDir) }) // left click
	go func() {
		for {
			select {
			case <-mOpen.ClickedCh:
				OpenWindow(o.URL, o.DataDir)
			case <-mPair.ClickedCh:
				if OpenWindow(o.URL+"#/settings", o.DataDir) && o.Show != nil {
					o.Show("#/settings") // the window was already open: take it to pairing
				}
			case <-mAuto.ClickedCh:
				if mAuto.Checked() {
					if err := SetAutostart(false); err == nil {
						mAuto.Uncheck()
					}
				} else if err := SetAutostart(true); err == nil {
					mAuto.Check()
				}
			case <-mQuit.ClickedCh:
				systray.Quit()
				return
			}
		}
	}()
}

// OpenWindow brings the app window to the front if it is already open, or else shows the UI in a
// standalone app window, falling back to the default browser when no Chromium-family browser is
// installed. It reports whether it raised a window that was already open (still on its own page).
func OpenWindow(url, dataDir string) (raised bool) {
	if raiseWindow(dataDir) {
		return true
	}
	if bin, args := chromium(); bin != "" {
		profile := filepath.Join(dataDir, "window-profile")
		args = append(args, "--app="+url, "--user-data-dir="+profile, "--class=pennylope", "--no-first-run",
			"--no-default-browser-check", "--window-size=1280,860")
		cmd := exec.Command(bin, args...)
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			return false
		}
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err == nil {
		go cmd.Wait()
	}
	return false
}

// chromium finds a browser that supports --app windows.
func chromium() (string, []string) {
	for _, n := range []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser", "vivaldi"} {
		if p, err := exec.LookPath(n); err == nil {
			return p, nil
		}
	}
	if runtime.GOOS == "linux" {
		if p, err := exec.LookPath("flatpak"); err == nil {
			for _, id := range []string{"com.google.Chrome", "org.chromium.Chromium", "com.brave.Browser", "com.microsoft.Edge"} {
				if exec.Command(p, "info", id).Run() == nil {
					return p, []string{"run", id}
				}
			}
		}
	}
	if runtime.GOOS == "windows" {
		for _, p := range []string{
			os.Getenv("ProgramFiles") + `\Google\Chrome\Application\chrome.exe`,
			os.Getenv("ProgramFiles(x86)") + `\Microsoft\Edge\Application\msedge.exe`,
			os.Getenv("LocalAppData") + `\Google\Chrome\Application\chrome.exe`,
		} {
			if _, err := os.Stat(p); err == nil {
				return p, nil
			}
		}
	}
	if runtime.GOOS == "darwin" {
		for _, p := range []string{"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"} {
			if _, err := os.Stat(p); err == nil {
				return p, nil
			}
		}
	}
	return "", nil
}

func notify(title, msg string) {
	if p, err := exec.LookPath("notify-send"); err == nil {
		exec.Command(p, "-a", "Pennylope", title, msg).Run()
	}
}

// ---- Linux launcher & autostart --------------------------------------------------

func xdgDir(env, fallback string) string {
	if d := os.Getenv(env); d != "" {
		return d
	}
	h, _ := os.UserHomeDir()
	return filepath.Join(h, fallback)
}

func autostartPath() string {
	return filepath.Join(xdgDir("XDG_CONFIG_HOME", ".config"), "autostart", "pennylope.desktop")
}

// AutostartEnabled reports whether Pennylope starts at login.
func AutostartEnabled() bool { _, err := os.Stat(autostartPath()); return err == nil }

// SetAutostart adds or removes the login entry (it starts hidden, in the tray).
func SetAutostart(on bool) error {
	if !on {
		err := os.Remove(autostartPath())
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(autostartPath()), 0o755); err != nil {
		return err
	}
	return os.WriteFile(autostartPath(), []byte(desktopEntry(exe, "app --hidden", iconPath())), 0o644)
}

func iconPath() string {
	return filepath.Join(xdgDir("XDG_DATA_HOME", ".local/share"), "icons", "hicolor", "512x512", "apps", "pennylope.png")
}

func desktopEntry(exe, args, icon string) string {
	return fmt.Sprintf(`[Desktop Entry]
Type=Application
Name=Pennylope
GenericName=Personal finance
Comment=Track income and expenses; syncs with your phone
Exec=%q %s
Icon=%s
Terminal=false
Categories=Office;Finance;
StartupWMClass=pennylope
StartupNotify=true
`, exe, args, icon)
}

// On Wayland, Chrome ignores --class for --app windows and names the window
// (its app_id) after the URL and profile instead. Desktops match a window to
// a launcher by that name, so a hidden launcher with this name gives the
// window our icon and title in the taskbar and Alt+Tab.
const windowAppID = "chrome-127.0.0.1__-Default"

func windowAliasEntry(exe, icon string) string {
	return fmt.Sprintf(`[Desktop Entry]
Type=Application
Name=Pennylope
Exec=%q app
Icon=%s
Terminal=false
NoDisplay=true
StartupWMClass=%s
`, exe, icon, windowAppID)
}

// Install copies the binary to ~/.local/bin, installs the icon and an app
// launcher entry, so Pennylope appears in the application menu.
func Install(iconPNG []byte, autostart bool) (string, error) {
	if runtime.GOOS != "linux" {
		return "", fmt.Errorf("install is only implemented for Linux; on other systems run `pennylope app` from a shortcut")
	}
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	self, _ = filepath.EvalSymlinks(self)
	home, _ := os.UserHomeDir()
	binDir := filepath.Join(home, ".local", "bin")
	dst := filepath.Join(binDir, "pennylope")
	if err := os.MkdirAll(binDir, 0o755); err != nil {
		return "", err
	}
	if self != dst {
		b, err := os.ReadFile(self)
		if err != nil {
			return "", err
		}
		tmp := dst + ".new"
		if err := os.WriteFile(tmp, b, 0o755); err != nil {
			return "", err
		}
		if err := os.Rename(tmp, dst); err != nil { // atomic, works while the old one runs
			return "", err
		}
	}
	if err := os.MkdirAll(filepath.Dir(iconPath()), 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(iconPath(), iconPNG, 0o644); err != nil {
		return "", err
	}
	appDir := filepath.Join(xdgDir("XDG_DATA_HOME", ".local/share"), "applications")
	if err := os.MkdirAll(appDir, 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(appDir, "pennylope.desktop"), []byte(desktopEntry(dst, "app", iconPath())), 0o644); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(appDir, windowAppID+".desktop"), []byte(windowAliasEntry(dst, iconPath())), 0o644); err != nil {
		return "", err
	}
	// the launcher, icon, login entry and binary installed under the old name (finmgr)
	legacyAutostart := removeLegacy()
	exec.Command("update-desktop-database", appDir).Run()
	for _, cmd := range []string{"kbuildsycoca6", "kbuildsycoca5"} { // refresh KDE's launcher cache
		if exec.Command(cmd).Run() == nil {
			break
		}
	}
	if autostart || legacyAutostart || AutostartEnabled() {
		// rewrite so it points at the installed binary
		os.Remove(autostartPath())
		if err := os.MkdirAll(filepath.Dir(autostartPath()), 0o755); err != nil {
			return "", err
		}
		if err := os.WriteFile(autostartPath(), []byte(desktopEntry(dst, "app --hidden", iconPath())), 0o644); err != nil {
			return "", err
		}
	}
	return dst, nil
}

// Uninstall removes the launcher, autostart entry, icon and installed binary
// (data is kept).
func Uninstall() {
	home, _ := os.UserHomeDir()
	for _, p := range []string{
		filepath.Join(xdgDir("XDG_DATA_HOME", ".local/share"), "applications", "pennylope.desktop"),
		filepath.Join(xdgDir("XDG_DATA_HOME", ".local/share"), "applications", windowAppID+".desktop"),
		autostartPath(), iconPath(), filepath.Join(home, ".local", "bin", "pennylope"),
	} {
		if err := os.Remove(p); err == nil {
			fmt.Println("removed", p)
		} else if !os.IsNotExist(err) && !strings.Contains(err.Error(), "no such") {
			fmt.Println("could not remove", p, err)
		}
	}
}

// removeLegacy deletes what an install under the old name (finmgr) left
// behind, and reports whether it had a login entry, so the new one keeps it.
func removeLegacy() (hadAutostart bool) {
	home, _ := os.UserHomeDir()
	data := xdgDir("XDG_DATA_HOME", ".local/share")
	oldAutostart := filepath.Join(xdgDir("XDG_CONFIG_HOME", ".config"), "autostart", "finmgr.desktop")
	_, err := os.Stat(oldAutostart)
	hadAutostart = err == nil
	for _, p := range []string{
		filepath.Join(data, "applications", "finmgr.desktop"),
		filepath.Join(data, "icons", "hicolor", "512x512", "apps", "finmgr.png"),
		filepath.Join(home, ".local", "bin", "finmgr"),
		oldAutostart,
	} {
		os.Remove(p)
	}
	return hadAutostart
}
