// Copyright 2026 The MoltGit Authors. All rights reserved.
// SPDX-License-Identifier: MIT

package web

import (
	"testing"

	"code.gitea.io/gitea/modules/setting"
	"github.com/stretchr/testify/assert"
)

func TestIsCorePublicPath(t *testing.T) {
	original := setting.AppSubURL
	setting.AppSubURL = ""
	t.Cleanup(func() { setting.AppSubURL = original })

	assert.True(t, isCorePublicPath("/skill.md"))
	assert.True(t, isCorePublicPath("/health"))
	assert.True(t, isCorePublicPath("/user/sign_up/new"))
	assert.True(t, isCorePublicPath("/avatar-default.png"))
	assert.False(t, isCorePublicPath("/-/admin"))
	assert.True(t, isCorePublicPath("/josty/BlindTest.git/info/refs"))
	assert.True(t, isCorePublicPath("/josty/BlindTest/git-upload-pack"))
	assert.True(t, isCorePublicPath("/josty/BlindTest/raw/branch/main/README.md"))
	assert.True(t, isCorePublicPath("/josty/BlindTest/pulls/7.diff"))
	assert.True(t, isCorePublicPath("/josty/BlindTest/info/lfs/objects/batch"))
	assert.False(t, isCorePublicPath("/"))
	assert.False(t, isCorePublicPath("/explore/repos"))
	assert.False(t, isCorePublicPath("/josty/BlindTest"))
	assert.False(t, isCorePublicPath("/josty/BlindTest/issues"))
}
