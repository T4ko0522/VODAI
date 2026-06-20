package metering_test

import (
	"bytes"
	"log/slog"
	"strings"
	"sync"
)

// logBuffer is a goroutine-safe capture of slog output used to assert
// best-effort WARN logging (queue full / insert failed / negative amount).
type logBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *logBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *logBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func (b *logBuffer) contains(substr string) bool {
	return strings.Contains(b.String(), substr)
}

func (b *logBuffer) logger() *slog.Logger {
	return slog.New(slog.NewTextHandler(b, &slog.HandlerOptions{Level: slog.LevelDebug}))
}
