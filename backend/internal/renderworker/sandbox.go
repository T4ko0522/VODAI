package renderworker

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"
	"github.com/docker/docker/client"
)

// SandboxPolicy defines security constraints for build sandbox containers.
type SandboxPolicy struct {
	Image       string
	TimeoutMs   int
	MemoryBytes int64
	NanoCPUs    int64
	PidsLimit   int64
	// NetworkName is the Docker network to attach the sandbox to.
	// This should be a dedicated network that only reaches MinIO.
	// If empty, defaults to "none" (no network).
	NetworkName string
}

func (p SandboxPolicy) networkMode() string {
	if p.NetworkName != "" {
		return p.NetworkName
	}
	return "none"
}

// SandboxResult holds the outcome of a sandbox execution.
type SandboxResult struct {
	ExitCode int
	Stdout   string
	Stderr   string
}

// 専用 ExitCode のセンチネル。コンテナの実 exit code と衝突しないよう
// 負値を割り当てる（POSIX の exit code は通常 0..255）。
const (
	// SandboxExitTimeout はタイムアウトでコンテナを KILL したことを示す。
	SandboxExitTimeout = -1
	// SandboxExitCancelled はユーザーが cancel_requested を立てて KILL したことを示す。
	SandboxExitCancelled = -2
)

// RunSandbox creates and runs a disposable sandbox container.
func RunSandbox(
	ctx context.Context,
	log *slog.Logger,
	policy SandboxPolicy,
	inputDir, outputDir string,
	repo JobRepository,
	jobID string,
) (*SandboxResult, error) {
	cli, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		return nil, fmt.Errorf("docker client: %w", err)
	}
	defer cli.Close()

	cfg := &container.Config{
		Image: policy.Image,
		User:  "1000:1000",
	}

	hostCfg := &container.HostConfig{
		ReadonlyRootfs: true,
		SecurityOpt:    []string{"no-new-privileges"},
		CapDrop:        []string{"ALL"},
		NetworkMode:    container.NetworkMode(policy.networkMode()),
		// /dev/shm を 1GiB に拡張。Docker デフォルトの 64MB では Chromium の
		// 共有メモリが枯渇し、Remotion SSR 中に frame 描画→FFmpeg パイプで
		// クラッシュ（exit 245 など）する事象が起きる。
		ShmSize: 1 << 30, // 1 GiB
		Resources: container.Resources{
			NanoCPUs:  policy.NanoCPUs,
			Memory:    policy.MemoryBytes,
			PidsLimit: &policy.PidsLimit,
		},
		Tmpfs: map[string]string{
			"/tmp": "rw,noexec,nosuid,size=2g",
		},
		Mounts: []mount.Mount{
			{Type: mount.TypeBind, Source: inputDir, Target: "/input", ReadOnly: true},
			{Type: mount.TypeBind, Source: outputDir, Target: "/output", ReadOnly: false},
		},
	}

	resp, err := cli.ContainerCreate(ctx, cfg, hostCfg, nil, nil, "")
	if err != nil {
		return nil, fmt.Errorf("container create: %w", err)
	}
	containerID := resp.ID
	shortID := shortContainerID(containerID)
	log.Info("sandbox created", "container", shortID, "job_id", jobID)

	// Ensure container is always removed.
	// 親 ctx がキャンセル済みでも cleanup を完走させるため WithoutCancel で派生する
	// （context.Background() を新規生成すると backend.md のコンテキスト規約に反する）。
	defer func() {
		rmCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		_ = cli.ContainerRemove(rmCtx, containerID, container.RemoveOptions{Force: true})
		log.Info("sandbox removed", "container", shortID)
	}()

	if err := cli.ContainerStart(ctx, containerID, container.StartOptions{}); err != nil {
		return nil, fmt.Errorf("container start: %w", err)
	}

	type resultOrErr struct {
		result *SandboxResult
		err    error
	}

	ch := make(chan resultOrErr, 1)

	// Wait for container completion
	go func() {
		waitCh, errCh := cli.ContainerWait(ctx, containerID, container.WaitConditionNotRunning)
		select {
		case body := <-waitCh:
			stdout, stderr := collectLogs(ctx, cli, containerID)
			ch <- resultOrErr{result: &SandboxResult{
				ExitCode: int(body.StatusCode),
				Stdout:   stdout,
				Stderr:   stderr,
			}}
		case waitErr := <-errCh:
			ch <- resultOrErr{err: fmt.Errorf("container wait: %w", waitErr)}
		}
	}()

	// Timeout watcher
	timeout := time.Duration(policy.TimeoutMs) * time.Millisecond
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	// Cancel watcher (10s interval)
	cancelTicker := time.NewTicker(10 * time.Second)
	defer cancelTicker.Stop()

	for {
		select {
		case r := <-ch:
			if r.err != nil {
				return nil, r.err
			}
			return r.result, nil

		case <-timer.C:
			log.Warn("sandbox timed out, killing", "container", shortID, "timeout_ms", policy.TimeoutMs)
			_ = cli.ContainerKill(ctx, containerID, "KILL")
			return &SandboxResult{
				ExitCode: SandboxExitTimeout,
				Stderr:   fmt.Sprintf("Container timed out after %dms", policy.TimeoutMs),
			}, nil

		case <-cancelTicker.C:
			status, err := repo.GetJobStatus(ctx, jobID)
			if err != nil {
				continue
			}
			if status == job.StatusCancelRequested {
				log.Info("cancel requested, killing sandbox", "container", shortID, "job_id", jobID)
				_ = cli.ContainerKill(ctx, containerID, "KILL")
				// 親 ctx がこの直後にキャンセルされても MarkCancelled を確実に
				// DB に反映できるよう、cleanup 用に親キャンセルを切り離す。
				cleanupCtx, cleanupCancel := context.WithTimeout(
					context.WithoutCancel(ctx), 10*time.Second,
				)
				if err := repo.MarkCancelled(cleanupCtx, jobID); err != nil {
					log.Warn("mark cancelled failed", "job_id", jobID, "err", err)
				}
				cleanupCancel()
				return &SandboxResult{
					ExitCode: SandboxExitCancelled,
					Stderr:   "Cancelled by user",
				}, nil
			}
		}
	}
}

// shortContainerID returns the first 12 characters of a Docker container ID,
// or the full ID if it is shorter (e.g. mocks / test fixtures).
func shortContainerID(id string) string {
	if len(id) <= 12 {
		return id
	}
	return id[:12]
}

func collectLogs(ctx context.Context, cli *client.Client, containerID string) (string, string) {
	stdout := readContainerLog(ctx, cli, containerID, true, false)
	stderr := readContainerLog(ctx, cli, containerID, false, true)
	return stdout, stderr
}

func readContainerLog(ctx context.Context, cli *client.Client, containerID string, showStdout, showStderr bool) string {
	reader, err := cli.ContainerLogs(ctx, containerID, container.LogsOptions{
		ShowStdout: showStdout,
		ShowStderr: showStderr,
	})
	if err != nil {
		return ""
	}
	defer reader.Close()
	data, _ := io.ReadAll(reader)
	// Strip Docker stream headers (8 bytes per frame)
	return stripDockerHeaders(string(data))
}

func stripDockerHeaders(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if r >= 0x09 { // keep tab and above
			b.WriteRune(r)
		}
	}
	return strings.TrimSpace(b.String())
}
