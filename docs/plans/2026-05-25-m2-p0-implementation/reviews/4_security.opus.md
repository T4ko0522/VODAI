# 4_security.opus.md — Phase 4 セキュリティ監査 (Opus)

## 監査対象範囲

- ブランチ: `feat/m2-p0-video-editing`
- 対象コミット範囲: `master..HEAD` = 49 コミット
- 変更スコープ: frontend のみ (backend / worker / 依存マニフェスト変更なし)
- 主な変更領域:
  - F-I-01: `frontend/src/app/api/v1/export/schema.ts` (`z.enum` に `"4k"` 追加, `RESOLUTION_MAP` に `3840x2160` 追加)
  - F-G-01 / F-G-03: `frontend/src/features/editor/domains/panels/services/analyze-api.ts` の `getAnalyzeTranscript` / `getAnalyzeShots`
  - F-G-01 / F-G-03: `panel-transcript.tsx` / `panel-storyboard.tsx` の jobId 手入力 UI
  - F-A-02: `track-history.ts` / `use-timeline-state.ts` の Track lock / solo / mute / Undo
  - F-D-03 / F-D-04: `text-presets.ts`, `bulk-style-confirm.tsx`, `inspector-panel.tsx` の一括スタイル適用
  - F-B-05 / F-C-01 / F-F-04: `clip-fade.ts`, `clip-effects-css.ts`, `clip-sequence.tsx`, `main-composition.tsx`, `handleAutoSplitFromShots`

## 総評

本 PR の変更は **すべてフロントエンド完結のクライアント側ロジック追加** であり、新規 / 変更されたサーバー API は `frontend/src/app/api/v1/export/schema.ts` の resolution 列挙拡張 1 件のみ。新規 panel が呼び出す `/api/v1/analyze/[jobId]/result/[kind]` は既存ルート (本 PR 変更外) で、認証 → ownership 検証 → kind allowlist → `encodeURIComponent` → 決定論的 MinIO キー組立を実施しており堅牢。シークレット直書き・依存追加・新規 untrusted パース経路はいずれも検出されず、**実害のある脆弱性は確認されなかった**。Phase 5 着手可。

検出結果: CRITICAL 0 件 / HIGH 0 件 / MEDIUM 0 件 / LOW 2 件 / INFO 3 件。

## 指摘

### LOW-1: 4K 解像度追加に伴うレンダーリソース消費の上限策が不在

- 該当: `frontend/src/app/api/v1/export/schema.ts:9,23` (`z.enum(["720p","1080p","4k"])` / `RESOLUTION_MAP["4k"] = 3840x2160`)
- 問題: `4k` (3840x2160) 解像度のレンダーは 1080p の 4 倍のピクセル面積を持つ。`/api/v1/export/render/route.ts` は zod 検証 + ownership 確認 + Go 側へジョブ作成委譲を実施しているが、本 PR 変更内には **per-user の同時 render 件数上限 / 単位時間あたりのジョブレート制限** は導入されていない (本 PR の責務外: Go 側で実施するアーキテクチャ)。
- 影響: 認証済みユーザー (実害は外部の anonymous attacker ではなく self-DoS / リソース食い荒らし)。直接的な漏洩・権限昇格はないが、4K の運用解禁により Worker / Storage の負荷ピークが従来の 4 倍まで増大する余地が生まれる。
- 推奨対応: M3 で予定されている Go 側レート制限 (`feedback_ratelimit-nextjs-intentional.md` の T-26/T-27) に **4K render の concurrency / queue size 制限** を 1 タスクとして追加。本 PR のマージ自体はブロックしない (LOW: 実在脆弱性ではなく運用上の留意点)。

### LOW-2: API エラーメッセージのサーバーレスポンス本文をクライアントへそのまま表示

- 該当:
  - `frontend/src/features/editor/domains/panels/services/analyze-api.ts:77` (`throw new AnalyzeApiError(res.status, body || res.statusText)`)
  - `frontend/src/features/editor/domains/panels/components/panel-transcript.tsx:84` / `panel-storyboard.tsx:87` (UI で `${err.status}): ${err.message}` を表示)
- 問題: `parseJsonOrThrow` がサーバーから返ったレスポンス本文を **そのまま** Error の message として後段 UI に流す。
- 影響: 現状の `/api/v1/analyze/[jobId]/result/[kind]/route.ts` (frontend/src/app/api/v1/analyze/\[jobId]/result/\[kind]/route.ts) は **`ErrResp.parse({ code, message })` で固定スキーマしか返さず**、サーバー実装由来のスタックトレースや内部パスを露出しない設計になっている (既存ルート、本 PR 変更外で検証済み)。よって現時点での情報漏えいは存在しない。一方、将来 Next.js のデフォルトエラーハンドラ等を経由するパスが追加された場合に raw body が UI に出る経路は残存する。
- 推奨対応: 本 PR では現状維持で可。将来 `parseJsonOrThrow` 側で `try { JSON.parse(body) } catch` し、構造化エラー (`code / message`) 以外は固定文言にフォールバックする防御層を入れると安心。

## OWASP Top 10 マッピング

| カテゴリ | 該当 | 備考 |
|---|---|---|
| A01: Broken Access Control | 非該当 | 新規 panel は既存 `[kind]/route.ts` (auth + ownership + Type=='analyze' + Status=='done' を全段強制) を経由。新規 export render も `getProjectById(userId, projectId)` で所有確認。 |
| A02: Cryptographic Failures | 非該当 | 暗号処理の追加なし。 |
| A03: Injection | 非該当 | jobId は `encodeURIComponent` 済み (`analyze-api.ts:155,164`)、kind は `ALLOWED_KINDS` set による許可リスト、resolution は zod enum、MinIO key は固定テンプレートから userId/projectId/jobId/kind のみで組み立て。 |
| A04: Insecure Design | LOW-1 (運用) | 4K リソース上限は M3 で扱う既知の宿題。 |
| A05: Security Misconfiguration | 非該当 | 新規環境変数 / CORS / Cookie 変更なし。 |
| A06: Vulnerable Components | 非該当 | 依存マニフェスト (`package.json` / `pnpm-lock.yaml` / `go.mod` / `pyproject.toml`) 変更なし。 |
| A07: Identification & Authn Failures | 非該当 | Supabase Auth + Bearer token (既存 `verifyBearer`) を維持。 |
| A08: Software & Data Integrity | 非該当 | クライアント側 state のみ。サーバー側永続化や rendering artifact はクライアント値を直書きせず、Go が `userID/projectID/jobID/output.mp4` を生成 (`backend/internal/renderworker/input.go:26`)。 |
| A09: Security Logging & Monitoring | 非該当 | 既存 `apiLogger` を流用、新規漏えい経路なし。 |
| A10: SSRF | 非該当 | 任意 URL を fetch する新規経路なし。 |
| LLM / AI 固有 (プロンプトインジェクション) | 非該当 | LLM / コード生成経路は本 PR で変更なし。 |

## 検証済みで非該当と判断した懸念事項

- **`seg.text` (Worker 出力) を `panel-transcript.tsx` で表示 → XSS 懸念**: 該当箇所は React JSX の子テキスト (`{seg.text}`, `panel-transcript.tsx:54`) で、`dangerouslySetInnerHTML` は不使用。`segments.map((seg) => ...)` の key は `${seg.start_ms}-${seg.end_ms}` で数値由来 → 安全。
- **`track.name` を `aria-label` に埋め込み (`timeline.tsx:541-565`)**: クライアント内 state のみ、外部信頼境界を持たない。React により属性値はエスケープ済み。
- **`effectsToFilterString` で CSS フィルタ文字列を `style.filter` に注入 (`clip-effects-css.ts:12-43`)**: 入力は Inspector の number 型 input にバインドされた `clip.effects.*` (数値前提)。React の `style` オブジェクト経由なので CSS プロパティ追加注入は不可。ランタイムに非数値が紛れた場合でも単一 CSS プロパティ値の内部に閉じる (ブラケットアウトしない)。フロント完結のため信頼境界外からの注入経路なし。
- **jobId 手入力 (`panel-transcript.tsx:111` / `panel-storyboard.tsx:118`) のパストラバーサル懸念**: `getAnalyzeTranscript(jobId.trim())` → `encodeURIComponent(jobId)` → 既存サーバルートで `goFetch('/jobs/${encodeURIComponent(jobId)}')` の二重エスケープ + ownership 検証 (`route.ts:95` `job.UserID !== userId`) により他ユーザーの jobId を当て推量で叩いても 404 が返るのみ。MinIO key も `analysis/${job.UserID}/${job.ProjectID}/${job.ID}/${kind}.json` で全て Go 側の検証済み値から組立 → トラバーサル不可。
- **`handleBulkUpdateClips` / `handleAutoSplitFromShots` (`use-timeline-state.ts:475-545`)**: クライアント内 state のみで状態遷移、外部入力なし。`textOverlay` の deep merge も型構造内に閉じる。
- **`bulkPresetId` → preset 適用 (`inspector-panel.tsx:864-873`)**: `DEFAULT_PRESETS.find(p => p.id === bulkPresetId)` で allowlist 比較、未一致時は early return。
- **シークレット直書き / commit 漏えい**: PR diff に対し `(SECRET|TOKEN|API_KEY|PASSWORD|BEGIN .* PRIVATE KEY|PRIVATE_KEY|ACCESS_KEY|sk-|ghp_|xox[abp]-)` を grep して 0 件 (唯一のヒットは `3_impl.md:153` の `RESEND_API_KEY` キー**名**への言及のみで、値の漏えいなし)。

## 補足 (本 PR 変更外、参考記録)

### INFO-1: `nul` (Windows 予約名) ファイルが worktree に残置

- 該当: worktree 直下の `nul` (untracked)、162 byte、内容: `{"session_id":"bc0e97e5-2f49-4325-9548-fb2bb9a9b8f1"` から始まる JSON 断片 + Windows ローカライズの「コマンドとして認識されていません」エラー出力。
- 原因推定: PowerShell / cmd で `cmd > nul` 形式のリダイレクトが、Windows の `NUL` デバイス特殊解釈ではなく実ファイル作成として処理された残骸 (mise / npm 等のスクリプトが Linux 想定で `> /dev/null` 相当を出している可能性)。
- 影響: PR には含まれていない (untracked)。`session_id` は単なる UUID で機密ではない。直接の脆弱性ではない。
- 推奨対応: `.gitignore` に `/nul` を追加するか、生成元を特定して PowerShell 互換 (`> $null`) に修正。本 PR のマージ条件ではない。

### INFO-2: `RenderJobInput.OutputKey` の Go 側の入力許容 (将来確認事項)

- 該当: `backend/internal/renderworker/input.go:22-27` (`ResolveOutputKey` は frontend からの `output_key` をそのまま返す)。
- 問題: 現状 `/api/v1/export/render/route.ts:84-98` の Next.js 経由では `OutputKey` を **送らない** ため外部経路は閉じている。しかし Go 側で `output_key` が指定された場合のサニタイズ (ディレクトリトラバーサル / 他ユーザー領域への書き込み) が `input.go` には見当たらない。
- 影響: 本 PR スコープ外。将来別エンドポイントから `output_key` を受ける拡張時にレビュー必須。
- 推奨対応: Go 側で `output_key` を受ける場合は `userId/projectId/` プレフィックス強制 (もしくは値を捨てて常に内部生成) を実装することを M3 以降のチェックリストに残す。

### INFO-3: `clip-effects-css.ts` の CSS フィルタ生成は信頼境界外入力を受けない前提

- 該当: `frontend/src/features/editor/domains/preview/utils/clip-effects-css.ts:12-43`
- 内容: 現状の `clip.effects.*` は Inspector の number 型入力にバインドされ、外部信頼境界を持たない。よって CSS インジェクションは不可。将来この値を **外部 (AI 生成 JSON / preset 配信 API 等)** から受ける拡張を入れる場合は、数値範囲クランプ + `Number.isFinite` チェックを `effectsToFilterString` 入口に入れること。

## 判定

- CRITICAL **0 件** / HIGH **0 件** / MEDIUM **0 件** / LOW **2 件** / INFO **3 件**
- BLOCKER (Phase 5 を止める指摘) なし。
- **Phase 5 着手の可否: 可**。
  - 理由: 信頼境界 (auth + ownership + allowlist + encodeURIComponent + 決定論的キー組立) が既存ルートで全段強制されており、本 PR で追加された入力経路 (resolution `"4k"`, jobId 手入力, テキストプリセット, トラックフラグ) はいずれも実害のある注入 / バイパス余地を作らない。LOW-1 は M3 でレート制限と合わせて扱う運用課題、LOW-2 は将来の防御層強化候補で本 PR のマージブロックには該当しない。
