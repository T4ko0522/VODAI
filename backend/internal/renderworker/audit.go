package renderworker

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

// RenderPolicyVersion は render サンドボックスに適用しているポリシー
// (ハードニング設定 / 成果物検査ルール / 環境固定) のバージョン。
// ポリシーを変更したら bump し、過去ジョブが「当時どのポリシーで実行されたか」を
// audit_logs から追跡できるようにする。
const RenderPolicyVersion = "v1"

// audit_logs.action の値。render ジョブの終端遷移ごとに 1 レコード書く。
const (
	auditActionRenderDone   = "render_done"
	auditActionRenderFailed = "render_failed"
	auditActionRenderDLQ    = "render_dlq"
)

// AuditRecorder is the seam used to write render audit_logs.
// *metering.AuditWriter satisfies it; nil disables the recording.
type AuditRecorder interface {
	Record(ctx context.Context, entry audit.Log)
}

// renderAuditDiff は audit_logs.diff (jsonb) に格納する render 監査メタデータ。
// 新テーブルは作らず、既存 audit_logs の diff カラムへ相乗りする。
type renderAuditDiff struct {
	JobID     string `json:"job_id"`
	ProjectID string `json:"project_id"`
	// InputHash は render_jobs.input (jsonb 生バイト列) の sha256。
	// input には artifact_manifest_key (ユーザー提出コードの manifest を指す) と
	// レンダリングパラメータ一式が含まれるため、この 1 値でジョブ入力全体を
	// 同定できる。常に取得可能 (input の JSON パースに失敗した DLQ でも算出できる)。
	InputHash string `json:"input_hash"`
	// ArtifactManifestKey は可読性のための補助情報 (パース成功時のみ)。
	ArtifactManifestKey string            `json:"artifact_manifest_key,omitempty"`
	BuilderImage        string            `json:"builder_image"`
	PolicyVersion       string            `json:"policy_version"`
	Limits              renderAuditLimits `json:"limits"`
	// ErrorCode は errors.go の終了理由カテゴリ (ERR_*)。成功時は省略。
	ErrorCode string `json:"error_code,omitempty"`
}

// renderAuditLimits はジョブに適用したリソース上限のスナップショット。
type renderAuditLimits struct {
	MemoryBytes int64 `json:"memory_bytes"`
	NanoCPUs    int64 `json:"nano_cpus"`
	PidsLimit   int64 `json:"pids_limit"`
	TimeoutMs   int   `json:"timeout_ms"`
}

// buildRenderAuditLog は render ジョブの終端遷移 (done / failed / dlq) に対応する
// audit_logs レコードを組み立てる。artifactManifestKey は input のパースに
// 失敗した経路では空を渡す。
func buildRenderAuditLog(
	j job.Job,
	policy SandboxPolicy,
	action, errorCode, artifactManifestKey string,
) audit.Log {
	sum := sha256.Sum256(j.Input)
	diff, _ := json.Marshal(renderAuditDiff{
		JobID:               j.ID,
		ProjectID:           j.ProjectID,
		InputHash:           "sha256:" + hex.EncodeToString(sum[:]),
		ArtifactManifestKey: artifactManifestKey,
		BuilderImage:        policy.Image,
		PolicyVersion:       RenderPolicyVersion,
		Limits: renderAuditLimits{
			MemoryBytes: policy.MemoryBytes,
			NanoCPUs:    policy.NanoCPUs,
			PidsLimit:   policy.PidsLimit,
			TimeoutMs:   policy.TimeoutMs,
		},
		ErrorCode: errorCode,
	})
	return audit.Log{
		UserID:      j.UserID,
		Actor:       audit.ActorWorker,
		Action:      action,
		EntityTable: "render_jobs",
		EntityID:    j.ID,
		Diff:        diff,
	}
}
