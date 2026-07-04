package renderworker

import (
	"bytes"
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
	"github.com/docker/docker/pkg/stdcopy"
)

// SandboxPolicy defines security constraints for build sandbox containers.
type SandboxPolicy struct {
	Image string
	// TimeoutMs はサンドボックス全体の打ち切り時間。単位はミリ秒。
	// `time.Duration(TimeoutMs) * time.Millisecond` で time.Duration に変換する。
	TimeoutMs int
	// MemoryBytes は cgroup memory.max の値。単位はバイト。
	MemoryBytes int64
	// NanoCPUs は CPU 時間の制限。単位はナノコア (1 CPU = 1_000_000_000)。
	NanoCPUs int64
	// PidsLimit は pids.max の値。単位はプロセス数。
	PidsLimit int64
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
		// 再現性 (同一入力→同一出力) のための環境固定。イメージ側
		// (backend/sandbox/Dockerfile) にも同値を焼いてあるが、イメージ差し替えや
		// 手動ビルドで欠落しないよう実行時にも明示する。
		// SOURCE_DATE_EPOCH はジョブ作成時刻ではなく 0 (1970-01-01T00:00:00Z) の
		// 固定値とする。ジョブ時刻を使うと同一入力でも実行のたびに成果物へ
		// 埋め込まれるタイムスタンプが変わり、bit-for-bit 再現性が壊れるため。
		Env: []string{
			"TZ=UTC",
			"LANG=C.UTF-8",
			"LC_ALL=C.UTF-8",
			"SOURCE_DATE_EPOCH=0",
		},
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

// collectLogs はコンテナの stdout / stderr を 1 回の ContainerLogs 呼び出しで
// 取得し、stdcopy で多重化を解いて分離する。
//
// Docker の non-TTY コンテナログは 8 バイトのフレームヘッダ
// (stream type 1byte / padding 3byte / size 4byte BE) で多重化されており、
// 単純なバイトフィルタでは size 4byte が任意値を取るため正しく剥がせない
// （pre-existing の `stripDockerHeaders` は size = 0x09 以上で非 ASCII として
// 落ちる場合があった）。stdcopy.StdCopy を使えばフレーム単位で正しく
// 復号できる。
func collectLogs(ctx context.Context, cli *client.Client, containerID string) (string, string) {
	reader, err := cli.ContainerLogs(ctx, containerID, container.LogsOptions{
		ShowStdout: true,
		ShowStderr: true,
	})
	if err != nil {
		return "", ""
	}
	defer reader.Close()

	var stdout, stderr bytes.Buffer
	if _, err := stdcopy.StdCopy(&stdout, &stderr, reader); err != nil && err != io.EOF {
		// 部分的に取得できた分は活かす（エラー時の診断は呼び出し側のログ）。
		_ = err
	}
	return strings.TrimSpace(stdout.String()), strings.TrimSpace(stderr.String())
}
