package renderworker

import (
	"fmt"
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
	maxOutputBytes = 10 * 1024 * 1024 * 1024 // 10 GB
	maxOutputFiles = 5
)

// InspectionOK is the result of a successful artifact inspection.
type InspectionOK struct {
	OutputPath string
	Bytes      int64
}

// InspectArtifact validates the sandbox output directory.
func InspectArtifact(outputDir, expectedFileName string) (*InspectionOK, error) {
	info, err := os.Stat(outputDir)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("output directory does not exist")
	}

	entries, err := os.ReadDir(outputDir)
	if err != nil {
		return nil, fmt.Errorf("read output dir: %w", err)
	}
	if len(entries) > maxOutputFiles {
		return nil, fmt.Errorf("too many output files: %d (max %d)", len(entries), maxOutputFiles)
	}

	outputPath := filepath.Join(outputDir, expectedFileName)
	stat, err := os.Lstat(outputPath)
	if err != nil {
		return nil, fmt.Errorf("expected output file not found: %s", expectedFileName)
	}

	// Symlink check
	if stat.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("output file is a symbolic link")
	}
	if !stat.Mode().IsRegular() {
		return nil, fmt.Errorf("output is not a regular file")
	}

	ext := strings.ToLower(filepath.Ext(expectedFileName))
	if !allowedExtensions[ext] {
		return nil, fmt.Errorf("disallowed file extension: %s", ext)
	}

	if stat.Size() == 0 {
		return nil, fmt.Errorf("output file is empty")
	}
	if stat.Size() > maxOutputBytes {
		return nil, fmt.Errorf("output file too large: %d bytes (max %d)", stat.Size(), maxOutputBytes)
	}

	return &InspectionOK{OutputPath: outputPath, Bytes: stat.Size()}, nil
}
