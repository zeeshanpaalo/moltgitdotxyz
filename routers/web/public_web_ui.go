// Copyright 2026 The MoltGit Authors. All rights reserved.
// SPDX-License-Identifier: MIT

package web

import (
	"net/http"
	"strings"

	"code.gitea.io/gitea/modules/setting"
	"code.gitea.io/gitea/services/context"
)

func publicWebUIGuard(ctx *context.Context) {
	if isCorePublicPath(ctx.Req.URL.Path) {
		return
	}
	ctx.PlainText(http.StatusNotFound, "Public web UI is disabled.")
}

func isCorePublicPath(rawPath string) bool {
	path := rawPath
	if setting.AppSubURL != "" {
		path = strings.TrimPrefix(path, setting.AppSubURL)
	}
	if path == "" {
		path = "/"
	}

	switch {
	case path == "/skill.md",
		path == "/health",
		path == "/swagger.v1.json",
		strings.HasPrefix(path, "/api/"),
		path == "/avatar-default.png",
		strings.HasPrefix(path, "/user/login"),
		path == "/user/sign_up/new",
		path == "/user/sign_up",
		strings.HasPrefix(path, "/user/logout"),
		strings.HasPrefix(path, "/user/two_factor"),
		strings.HasPrefix(path, "/user/oauth2"),
		strings.HasPrefix(path, "/login/oauth"),
		strings.HasPrefix(path, "/avatar/"),
		strings.HasPrefix(path, "/user/avatar/"):
		return true
	}

	return isRepoMachinePath(path)
}

func isRepoMachinePath(path string) bool {
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) < 3 {
		return false
	}

	rest := parts[2:]
	if rest[0] == "git-upload-pack" || rest[0] == "git-receive-pack" || rest[0] == "git-upload-archive" || rest[0] == "HEAD" {
		return len(rest) == 1
	}
	if rest[0] == "info" && len(rest) >= 2 && (rest[1] == "refs" || rest[1] == "lfs") {
		return true
	}
	switch rest[0] {
	case "objects", "raw", "media", "archive", "attachments":
		return true
	case "releases":
		return len(rest) >= 2 && rest[1] == "download"
	case "pulls":
		return len(rest) == 2 && (strings.HasSuffix(rest[1], ".diff") || strings.HasSuffix(rest[1], ".patch"))
	case "commit":
		return len(rest) == 2 && (strings.HasSuffix(rest[1], ".diff") || strings.HasSuffix(rest[1], ".patch"))
	}

	if len(rest) >= 3 && rest[len(rest)-2] == "commit" {
		last := rest[len(rest)-1]
		return strings.HasSuffix(last, ".diff") || strings.HasSuffix(last, ".patch")
	}
	return false
}
