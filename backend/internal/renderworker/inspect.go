package renderworker

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Allowed output file extensions
var allowedExtensions = map[string]bool{
	".mp4":  true,
	".webm": true,
	".mkv":  true,
}

const (
	// maxOutputFileBytes は 1 ファイルあたりのサイズ上限。
	maxOutputFileBytes = 10 * 1024 * 1024 * 1024 // 10 GB
	// maxOutputTotalBytes は出力ディレクトリ全体の合計サイズ上限。
	// 現状は期待ファイル 1 つのみ許可のため実質同値だが、将来
	// thumbnail / logs 等を許可した際の DoS 抑止として独立に持つ。
	maxOutputTotalBytes = 10 * 1024 * 1024 * 1024 // 10 GB
	maxOutputFiles      = 5
)

// inspectLimits は検査の上限値。テストから小さい値を注入できるよう
// InspectArtifact 本体から分離している。
type inspectLimits struct {
	MaxFileBytes  int64
	MaxTotalBytes int64
	MaxFiles      int
}

func defaultInspectLimits() inspectLimits {
	return inspectLimits{
		MaxFileBytes:  maxOutputFileBytes,
		MaxTotalBytes: maxOutputTotalBytes,
		MaxFiles:      maxOutputFiles,
	}
}

// InspectionOK is the result of a successful artifact inspection.
type InspectionOK struct {
	OutputPath string
	Bytes      int64
}

// InspectArtifact validates the sandbox output directory.
//
// サンドボックス内のユーザーコードは /output へ任意のファイルを書けるため、
// 期待ファイル単体ではなくディレクトリ全体を走査して以下を拒否する:
//
//   - パストラバーサル (`..` / 絶対パス / 区切り文字を含む期待ファイル名)
//   - symlink / hardlink (Nlink > 1) — 検査後の TOCTOU やホスト側ファイルの
//     読み出しに悪用されうる
//   - ディレクトリ / FIFO / デバイス等の非 regular ファイル
//   - 期待ファイル以外の想定外ファイル (sandbox entrypoint は output.mp4 のみ生成する)
//   - ファイル数上限 / 1 ファイルサイズ上限 / 合計サイズ上限
func InspectArtifact(outputDir, expectedFileName string) (*InspectionOK, error) {
	return inspectArtifact(outputDir, expectedFileName, defaultInspectLimits())
}

func inspectArtifact(outputDir, expectedFileName string, limits inspectLimits) (*InspectionOK, error) {
	if err := validateExpectedFileName(expectedFileName); err != nil {
		return nil, err
	}

	info, err := os.Stat(outputDir)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("output directory does not exist")
	}

	entries, err := os.ReadDir(outputDir)
	if err != nil {
		return nil, fmt.Errorf("read output dir: %w", err)
	}
	if len(entries) > limits.MaxFiles {
		return nil, fmt.Errorf("too many output files: %d (max %d)", len(entries), limits.MaxFiles)
	}

	var (
		totalBytes int64
		result     *InspectionOK
	)
	for _, entry := range entries {
		name := entry.Name()
		path := filepath.Join(outputDir, name)

		// Lstat でリンク自体を見る (Stat だとリンク先を辿ってしまう)。
		stat, err := os.Lstat(path)
		if err != nil {
			return nil, fmt.Errorf("stat output entry: %w", err)
		}
		if stat.Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("output contains a symbolic link: %s", name)
		}
		if stat.IsDir() {
			return nil, fmt.Errorf("output contains an unexpected directory: %s", name)
		}
		if !stat.Mode().IsRegular() {
			return nil, fmt.Errorf("output contains a non-regular file: %s", name)
		}
		if hasMultipleHardLinks(stat) {
			return nil, fmt.Errorf("output contains a hard-linked file: %s", name)
		}
		if name != expectedFileName {
			return nil, fmt.Errorf("output contains an unexpected file: %s", name)
		}

		ext := strings.ToLower(filepath.Ext(name))
		if !allowedExtensions[ext] {
			return nil, fmt.Errorf("disallowed file extension: %s", ext)
		}
		if stat.Size() == 0 {
			return nil, fmt.Errorf("output file is empty")
		}
		if stat.Size() > limits.MaxFileBytes {
			return nil, fmt.Errorf("output file too large: %d bytes (max %d)", stat.Size(), limits.MaxFileBytes)
		}

		totalBytes += stat.Size()
		result = &InspectionOK{OutputPath: path, Bytes: stat.Size()}
	}

	if totalBytes > limits.MaxTotalBytes {
		return nil, fmt.Errorf("output directory too large: %d bytes (max %d)", totalBytes, limits.MaxTotalBytes)
	}
	if result == nil {
		return nil, fmt.Errorf("expected output file not found: %s", expectedFileName)
	}
	return result, nil
}

// validateExpectedFileName は期待ファイル名が単一のファイル名 (ベース名) で
// あることを検証する。`..` や絶対パス、パス区切りを含む値を弾き、
// outputDir 外への到達 (パストラバーサル) を防ぐ。
func validateExpectedFileName(name string) error {
	if name == "" || name == "." || name == ".." ||
		filepath.IsAbs(name) ||
		name != filepath.Base(filepath.Clean(name)) {
		return fmt.Errorf("invalid expected file name: %q", name)
	}
	return nil
}

// FileSHA256 はファイル内容の SHA-256 を hex 文字列で返す。
// 成果物 integrity 用にアップロード前の算出で使う。
func FileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("open for hash: %w", err)
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", fmt.Errorf("hash file: %w", err)
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
