//go:build !unix

package renderworker

import "os"

// hasMultipleHardLinks は非 unix 環境では常に false を返す (Nlink を取得する
// 移植性のある手段がないため)。renderworker の実行環境は Linux コンテナ前提で
// あり、このパスは Windows 上での開発ビルドを通すためだけに存在する。
func hasMultipleHardLinks(_ os.FileInfo) bool {
	return false
}
