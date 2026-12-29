package main

import _ "embed"

// macOS shows icons on a grid with a margin; without it the icon is larger than all others in the Dock.
//
//go:embed assets/icon-macos.png
var icon []byte
