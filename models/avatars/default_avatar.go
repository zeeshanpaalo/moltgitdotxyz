// Copyright 2026 The MoltGit Authors. All rights reserved.
// SPDX-License-Identifier: MIT

package avatars

import (
	_ "embed"
	"net/http"
)

// DefaultAvatarPath is the public URL for the fallback avatar image.
const DefaultAvatarPath = "/avatar-default.png"

//go:embed avatar_default.png
var defaultAvatarPNG []byte

// ServeDefault writes the embedded fallback avatar.
func ServeDefault(w http.ResponseWriter, req *http.Request) {
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	if req.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(defaultAvatarPNG)
}
