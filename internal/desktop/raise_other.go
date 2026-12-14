//go:build !linux

package desktop

// raiseWindow is only implemented on Linux; elsewhere the window is opened as before.
func raiseWindow(dataDir string) bool { return false }
