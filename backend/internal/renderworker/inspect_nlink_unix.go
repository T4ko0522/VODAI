//go:build unix

package renderworker

import (
	"os"
	"syscall"
)

// hasMultipleHardLinks は inode のリンク数が 2 以上 (= 同一実体への
// hardlink が他に存在する) かを返す。hardlink は検査合格後に別パス経由で
// 内容を差し替える TOCTOU 攻撃に悪用されうるため拒否対象とする。
func hasMultipleHardLinks(info os.FileInfo) bool {
	st, ok := info.Sys().(*syscall.Stat_t)
	return ok && st.Nlink > 1
}
