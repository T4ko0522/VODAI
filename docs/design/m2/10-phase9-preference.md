# 10. Phase 9 好み記憶 — 3 レイヤー設計

**上位**: [00-overview.md](00-overview.md)
**前提**: [`docs/design/preference-design.md`](../preference-design.md) (DB スキーマ・嗜好抽出アルゴリズム・weight 更新ルール・LLM プロンプト注入フォーマット・UI 要件はここで確定済み)
**対象タスク**: T-09 / T-10 / T-11 / T-12 / T-13
**スコープ**: M2 着手分のみ。Phase 9 完成は M3 にまたぐ可能性を許容する。

---

## 0. このドキュメントが扱う範囲

`preference-design.md` (以下「上位設計」) は **Phase 9 全体の仕様** を確定している。本ドキュメントは上位設計を**前提**として、M2 で「どのファイルに」「どんなインターフェースで」「どんな順番で」実装するかという **着手レベルの設計** を固定する。仕様変更が必要になった場合は本ドキュメントではなく上位設計を改訂する (T-20 で同期)。

### 上位設計から変えないこと
- DB スキーマ (`preference_profiles` テーブル / カラム定義 / RLS)
- `source` ENUM の使い分け
- `key` の命名規約 (ドット階層 + 第一階層カテゴリ)
- weight 更新アルゴリズム (採用 +1.0 / 却下 -0.5 / Undo -0.3 / 指数減衰 λ=0.01)
- プロンプト注入フォーマット (上位設計 §6.3)
- 制約値 (1 ユーザー 200 件 / content 1000 字 / evidence 10KB / 抽出最短 1 時間)

### 本ドキュメントで初めて決めること
- パッケージ / モジュール配置
- 関数シグネチャ / インターフェース定義
- LLM 呼び出しの責務 (Go / Python のどちら) ← **要設計判断あり**
- バッチ抽出の実行方式 (cron / goroutine タイマー)
- Settings UI の Server / Client 分割
- M2 内の着手順序

---

## 1. 重要: 上位設計と最近の意思決定の矛盾

実装着手前に**必ず**決着が必要な責務境界の矛盾が 2 点ある。本節で論点を整理し、§2 で推奨案を提示する。

### 1.1 LLM を Go と Python のどちらで呼ぶか

| ソース | 言うこと |
|--------|----------|
| `[[project_worker-architecture]]` (2026-04-11, 33 日前) | **LLM は Go 集約**。Python worker は ASR / 感情検出 / シーン検出の ML 推論専念 |
| `preference-design.md` §4.1 (担当分担表) | 嗜好抽出 = **Go Backend** (バッチで LLM 抽出) |
| `2_plan.md` T-13 担当レイヤー | **worker (Python)** が好み抽出パイプラインを実装 |
| `5_final.md` Codex MUST-5 (T-10 責務境界) | Go は preference 取得 + payload 付与まで / **Python は prompt assembly** |

これらは同時に成立しない。

### 1.2 矛盾の機構的整理

問題を 2 つに分解する:

#### 問題 A: 嗜好抽出 (T-13) の LLM 呼び出しはどこで行うか
- **A-1**: Go (上位設計 §4.1 / 直近メモリ)
- **A-2**: Python worker (T-13 担当レイヤー)
- **A-3**: Python が候補抽出 (rule / embedding) → Go が LLM 検証 (折衷)

#### 問題 B: チャット理解 / コード生成時の prompt assembly (T-10) はどこで行うか
- **B-1**: Go (直近メモリ「LLM 集約」と整合 / 既存 `executeChatUnderstandingJob` も Go)
- **B-2**: Python worker (Codex MUST-5)

---

## 2. 責務境界 — 実装着手時に再判断 (M2 User Gate 結果)

### 2.1 状態: 保留

§1 の矛盾は M2 計画段階では **決着させない** ことを User Gate で確定 (2026-05-14)。`5_final.md` の Codex MUST-5「採用」記録は**そのまま維持**し、T-09 / T-10 / T-13 の実装着手時点で改めて判断する。

理由:
- Codex MUST-5 は 5_final.md で User Gate 承認済みの決定。設計段階で覆すには根拠と影響範囲の精査が必要
- M2 着手まで時間があり、その間に worker-architecture メモリの更新や roadmap の追加調整が入る可能性
- 着手時に最新のコード状態 (M1 完了後の usecase 構造) を見てから判断するほうが安全

### 2.2 2 案の併記

実装着手時には以下の 2 案を比較して再判断する。

#### 案 A: Go 側に LLM 呼び出しと prompt assembly を集約 (worker-architecture メモリ整合)

```
┌──────────────────────────────────────────────────────────────┐
│ Frontend (Next.js)                                            │
│  ├─ /settings/preferences         : 一覧 / 削除 / weight UI    │
│  └─ /api/v1/preferences (CRUD)    : Go に薄くプロキシ          │
└─────────────────────┬────────────────────────────────────────┘
                      │ REST (CRUD)
┌─────────────────────▼────────────────────────────────────────┐
│ Go Backend                                                    │
│  ├─ internal/usecase/preference/    : 取得/更新/重み計算       │
│  ├─ internal/infra/db/postgres/     : preference_repository   │
│  ├─ internal/usecase/chat/          : prompt assembly でフェッチ│
│  └─ Gemini API 呼び出し              : 抽出時の LLM 推論本体    │
└─────────────────────┬────────────────────────────────────────┘
                      │ Redis Pub/Sub (抽出ジョブ結果通知)
┌─────────────────────▼────────────────────────────────────────┐
│ Python Worker                                                 │
│  └─ src/usecase/extract_preferences.py                        │
│      : 会話履歴の前処理 / 候補スコアリング (ML / 規則)         │
│        Go に候補リストを返し、LLM 抽出は Go 側で実施           │
└──────────────────────────────────────────────────────────────┘
```

利点:
- `[[project_worker-architecture]]` 「LLM Go 集約」と整合
- 既存 `executeChatUnderstandingJob` (Go) を最小変更で拡張可能
- Go ↔ Python のホップが増えず、SSE chunk publish の起点もシンプル

欠点:
- 5_final.md Codex MUST-5「採用」と矛盾 → 5_final.md 補記が必要

#### 案 B: Codex MUST-5 のまま採用 (Python が prompt assembly)

- Python worker 側で prompt template を保持
- Go は preference を payload に詰めて Redis 経由で Python に渡す
- Python が最終 system prompt を組み立て、Go へ返却
- Go が組み立て済みプロンプトで LLM (Gemini) を呼ぶ

利点:
- 5_final.md User Gate の決定をそのまま維持
- prompt template の変更が Python のみで完結

欠点:
- Go ↔ Python の往復が 1 回増える (SSE chunk publish 起点が分かれる)
- `[[project_worker-architecture]]` メモリの「LLM Go 集約」原則の例外が必要
- worker への依存が増え、worker 停止時の影響範囲が広がる

### 2.3 判断のタイミング

| マイルストーン | 何をする |
|--------------|---------|
| M2 計画段階 (本ドキュメント作成時) | **判断しない** — 2 案を併記 |
| T-09 着手直前 | 実装担当が最新コードを見て初稿の判断 |
| T-10 着手前 | 最終確定 + 5_final.md に補記 (採用案を選ぶ。MUST-5 採用なら「採用継続」、不採用なら「採用 → 不採用に変更、根拠は本書」) |

### 2.4 §3 以降の実装設計が依存する範囲

§3 (T-09) は **どちらの案でも変更なし** (preference repo / usecase 骨格は共通)。

§4 (T-10) と §7 (T-13) は 2 案で異なる:
- **§4 / §7 は案 A を前提とした記述** にしているが、判断結果に応じて差し替え可能
- 案 B 採用時の代替記述は T-10 / T-13 着手時に追記する

---

## 3. T-09: Go preference repository / usecase 骨格

### 3.1 パッケージ配置

```
backend/
├── internal/
│   ├── domain/
│   │   └── preference/                   ← 新規
│   │       ├── preference.go             : entity (Preference struct)
│   │       ├── key.go                    : key 命名規約のバリデーション
│   │       └── weight.go                 : weight 更新ロジック + 指数減衰計算
│   ├── usecase/
│   │   └── preference/                   ← 新規
│   │       ├── service.go                : Service (Get/Create/Update/Delete/UpdateWeight)
│   │       ├── injection.go              : システムプロンプト構築 (T-10)
│   │       └── service_test.go
│   └── infra/
│       └── db/
│           └── postgres/
│               └── preference_repository.go ← 新規
```

既存の `internal/usecase/chat/service.go` / `internal/infra/db/postgres/chat_message_repository.go` の命名・粒度を踏襲する。

### 3.2 ドメイン型

```go
// internal/domain/preference/preference.go
package preference

import (
    "time"
)

type Source string

const (
    SourceChat         Source = "chat"
    SourceAcceptReject Source = "accept_reject"
    SourceManual       Source = "manual"
    SourceSystem       Source = "system"
)

type Scope string

const (
    ScopeUser    Scope = "user"
    ScopeProject Scope = "project" // MVP では未使用
)

type Preference struct {
    ID         string
    UserID     string
    Scope      Scope
    ProjectID  *string // MVP では常に nil
    Title      string
    Content    string
    Tags       []string
    Key        string
    Value      []byte // jsonb として渡す
    Weight     float64
    Source     Source
    Evidence   []byte // jsonb として渡す
    IsDeleted  bool
    CreatedAt  time.Time
    UpdatedAt  time.Time
}

// EffectiveWeight returns weight × exp(-λ × days_since_updated).
// λ = 0.01 (half-life ≈ 69 days). 上位設計 §5.2 を実装。
func (p Preference) EffectiveWeight(now time.Time) float64 { /* ... */ }

// Category returns the first dotted segment of Key (e.g. "subtitle" from "subtitle.font_family").
func (p Preference) Category() string { /* ... */ }
```

### 3.3 Repository インターフェース

```go
// internal/usecase/preference/service.go
package preference

import (
    "context"

    "github.com/t4ko0522/vodai/backend/internal/domain/preference"
)

type Repository interface {
    Get(ctx context.Context, userID, id string) (*preference.Preference, error)
    ListByUser(ctx context.Context, userID string, includeDeleted bool) ([]*preference.Preference, error)
    FindByKey(ctx context.Context, userID, key string) (*preference.Preference, error)
    Create(ctx context.Context, p *preference.Preference) error
    Update(ctx context.Context, p *preference.Preference) error
    SoftDelete(ctx context.Context, userID, id string) error
    // 抽出バッチ向け: 同一 key の upsert (existence チェック + weight 加算)
    UpsertByKey(ctx context.Context, p *preference.Preference, weightDelta float64) error
}

type Service struct {
    repo Repository
    now  func() time.Time // テスト用に注入
}

func NewService(repo Repository, now func() time.Time) *Service { /* ... */ }
```

### 3.4 Service が提供する usecase

| メソッド | 用途 | 完了条件で検証する境界 |
|---------|------|-------------------|
| `Get(ctx, userID, id)` | 単体取得 | 他ユーザの id を要求した場合に `ErrNotFound` (RLS 越境テスト) |
| `ListByUser(ctx, userID)` | Settings 表示用一覧 | `is_deleted = false` のみ。effective_weight で降順ソート |
| `Create(ctx, input)` | manual / system 用 INSERT | weight 範囲チェック (0.1〜100.0) |
| `UpdateWeight(ctx, userID, id, delta, source)` | 採用 / 却下 / Undo / 重複抽出 | 0.1 未満は 0.1 にクランプ。100.0 超は 100.0 にクランプ。weight ≤ 0.1 まで下がったら次回バッチで論理削除候補 |
| `SoftDelete(ctx, userID, id)` | UI からの削除 | `is_deleted = true` のみ。物理削除はしない |
| `BuildInjection(ctx, userID)` | T-10 用。注入文字列を返す | 0 件でも空文字列で安全に返る (panic しない) |

### 3.5 単体テスト方針

- **fake repo (in-memory)** を用意して service 層のロジック (weight クランプ / カテゴリ集計 / 0 件処理) をテスト
- **postgres 統合テスト** は `//go:build integration` で `testcontainers-go` を使う想定 (M3 の T-21 で CI 化)
- RLS 越境テストは integration 側で `user_id = X` で INSERT し、`Get(userID=Y, id=X の id)` が `ErrNotFound` を返すことを確認

### 3.6 完了条件 (T-09)

- [ ] 上記 6 メソッドの単体テストが各 1 件以上 (境界値含む)
- [ ] `BuildInjection` が好み 0 件で空文字列を返すケースをテスト
- [ ] context.Context が全関数の第 1 引数 (.claude/rules/backend.md 遵守)
- [ ] `weight < 0.1` クランプ / `weight > 100.0` クランプ / 指数減衰 の 3 ケースが weight.go テストで covered

---

## 4. T-10: LLM プロンプト注入

### 4.1 注入点

Go 側 worker (`cmd/worker/main.go` → M1 の T-05a 後は `internal/usecase/chat/`) の `executeChatUnderstandingJob` 内で、LLM 呼び出し直前に呼び出す。

```go
// internal/usecase/chat/service.go (M1 T-05a 抽出後)
func (s *Service) ExecuteUnderstanding(ctx context.Context, job *Job) error {
    prefInjection, err := s.preferenceService.BuildInjection(ctx, job.UserID)
    if err != nil {
        // 失敗してもチャット理解は継続 (best-effort)
        slog.Warn("preference injection failed", "err", err, "user_id", job.UserID)
        prefInjection = ""
    }
    systemPrompt := s.basePromptBuilder.Build(prefInjection)
    return s.llm.Stream(ctx, systemPrompt, job.UserMessage, ...)
}
```

### 4.2 注入フォーマット

上位設計 §6.3 に準拠。`BuildInjection` の出力例:

```
## ユーザーの編集嗜好

以下はこのユーザーの過去の編集傾向から学習した嗜好です。
提案時にはこれらの嗜好を考慮してください。ただし、ユーザーが明示的に
異なる指示を出した場合はそちらを優先してください。

### テロップ
- フォントは Noto Sans JP を好む (確信度: 高)
- テロップ位置は画面下 80% を好む (確信度: 高)

### テンポ
- カットは 3 秒以内を好む (確信度: 高)
```

### 4.3 上位設計の選別ロジック

- `is_deleted = false` のみ
- effective_weight 降順
- カテゴリごとに上位 5 件 / 全体最大 30 件
- 確信度ラベル: `effective_weight >= 3.0` → 高 / `>= 1.5` → 中 / `< 1.5` → 低

### 4.4 完了条件 (T-10)

- [ ] LLM 呼び出し直前の preference fetch がスタブ化可能 (`PreferenceService` interface 経由)
- [ ] 0 件で空文字列、注入 SKIP (panic しない)
- [ ] BuildInjection の出力が上位設計 §6.3 のフォーマットと一致するゴールデンテスト 1 件
- [ ] preference fetch 失敗時にチャット理解が継続する (best-effort) ことを示すテスト
- [ ] T-13 が完成していなくても T-10 単体で動く (テストデータでも注入できる)

---

## 5. T-11: `/api/v1/preferences` CRUD ルート

### 5.1 エンドポイント仕様

| Method | Path | 用途 | レスポンス |
|--------|------|------|-----------|
| `GET` | `/api/v1/preferences` | 一覧取得 (カテゴリ別グループ化、effective_weight 計算済み) | `{ "preferences": [...], "categories": {...} }` |
| `POST` | `/api/v1/preferences` | manual 追加 | 作成された Preference |
| `PATCH` | `/api/v1/preferences/[preferenceId]` | weight 更新 / title・content 編集 | 更新後の Preference |
| `DELETE` | `/api/v1/preferences/[preferenceId]` | 論理削除 | `{ "success": true }` |

OpenAPI 反映は T-19。

### 5.2 ファイル配置

```
frontend/src/app/api/v1/preferences/
├── route.ts                          : GET / POST
├── schema.ts                         : Zod schemas
├── __tests__/route.test.ts
└── [preferenceId]/
    └── route.ts                      : PATCH / DELETE
```

### 5.3 Zod スキーマ (抜粋)

```ts
// schema.ts
import { z } from "zod"

export const PreferenceSourceSchema = z.enum(["chat", "accept_reject", "manual", "system"])
export const PreferenceScopeSchema = z.enum(["user", "project"])

export const PreferenceSchema = z.object({
  id: z.string().uuid(),
  scope: PreferenceScopeSchema,
  title: z.string().min(1).max(200),
  content: z.string().max(1000),
  tags: z.array(z.string()).max(20),
  key: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/),
  value: z.record(z.unknown()),
  weight: z.number().min(0.1).max(100.0),
  effectiveWeight: z.number().min(0),
  source: PreferenceSourceSchema,
  isDeleted: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const CreatePreferenceRequestSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().max(1000).optional(),
  tags: z.array(z.string()).max(20).optional(),
  key: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/),
  value: z.record(z.unknown()),
  weight: z.number().min(0.1).max(100.0).optional(),
})

export const UpdatePreferenceRequestSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  content: z.string().max(1000).optional(),
  tags: z.array(z.string()).max(20).optional(),
  weight: z.number().min(0.1).max(100.0).optional(),
})
```

### 5.4 認証と RLS

- **必ずサーバ側でセッション検証** (`.claude/rules/nextjs_backend.md`)
- Supabase クライアントは server-side で `auth.uid()` を使い、RLS に頼る
- リクエスト body の userId は受け付けない (常に session から取得)

### 5.5 完了条件 (T-11)

- [ ] 4 メソッドが Zod 検証 + 認証 + RLS 経由 DB 操作で動作
- [ ] 認証なしリクエストは 401
- [ ] 他ユーザの preferenceId を PATCH/DELETE 指定しても RLS で 404 相当に落ちる
- [ ] Vitest で route テストが 4 件以上 (正常系 / 認証失敗 / バリデーション失敗 / 他ユーザリソース)
- [ ] DB 直接アクセスではなく `data/` 配下の repo 関数経由 (rules 遵守)

---

## 6. T-12: Settings → Preferences ページ

### 6.1 配置

```
frontend/src/app/(authed)/settings/preferences/
├── page.tsx                                : Server Component (一覧取得)
├── preferences-list.tsx                    : Client Component (削除 / weight スライダー)
├── preference-card.tsx                     : Presentational (Server / props のみ)
├── empty-state.tsx                         : Presentational (Server)
└── __tests__/                               : Vitest + Playwright
```

### 6.2 Server / Client 分割方針

- **page.tsx**: Server Component。Supabase から好み一覧を取得し props 経由で渡す
- **preferences-list.tsx**: Client Component。`useState` で個別削除 / weight スライダーの楽観更新、`fetch` で `/api/v1/preferences/:id` を叩く
- **preference-card.tsx / empty-state.tsx**: Presentational。`"use client"` 不要

### 6.3 UI 仕様

上位設計 §7.1 を実装:
- カテゴリ別にアコーディオン (`subtitle` / `color` / `tempo` / `audio` / `layout` / `general`)
- 各カード: title / tags / weight スライダー (0.1〜10.0) / source アイコン / `updated_at`
- effective_weight ゲージ (進捗バー)
- 削除ボタンで confirm dialog → API DELETE

### 6.4 状態管理

- **loading / error / success** を明示的に分岐 (`.claude/rules/frontend.md`)
- 削除中の楽観更新 + 失敗時のロールバック
- スライダー変更は debounce 500ms で PATCH

### 6.5 完了条件 (T-12)

- [ ] Server Component デフォルト、フォーム部分のみ Client 分離
- [ ] 空状態 / loading / error の描画分岐が固定
- [ ] Playwright 1 シナリオ: 「一覧表示 → 削除 → 削除済みが消える」が green
- [ ] アクセシビリティ: ボタンに `type`、アイコンのみボタンに `aria-label` (rules 遵守)

---

## 7. T-13: Worker 好み抽出パイプライン (ドラフト)

### 7.1 §2.1 推奨案 (A-3) を採用した場合の責務

| 担当 | 処理 |
|------|------|
| Python worker | (a) 会話履歴を Redis 経由で受信 / (b) 区切り (segmenting) と前処理 / (c) embedding ベースのクラスタリングで嗜好候補を抽出 / (d) Go に候補リストを Pub/Sub or キュー経由で返却 |
| Go backend | (e) 候補リストを受け取り、LLM (Gemini) で確信度付きの構造化 JSON 化 / (f) スキーマ検証 / (g) `UpsertByKey` で `preference_profiles` を更新 |

### 7.2 ファイル配置

```
worker/src/
├── usecase/
│   └── extract_preferences.py              : メインのジョブ関数
├── pipeline/
│   └── preference_extraction.py            : pipeline runner 配下 or 独立 runner
└── domain/
    └── preference_candidate.py             : 候補データ型 (PreferenceCandidate)
```

### 7.3 Python 側スコープ (M2 着手分)

- **`source: chat` のみ**。`source: accept_reject` は M3 で別タスク
- 入力: `user_id`, `chat_messages` の `since` タイムスタンプ
- 出力: `PreferenceCandidate[]` (Go 側 schema と整合する JSON)

```python
# worker/src/domain/preference_candidate.py
from pydantic import BaseModel, Field

class PreferenceCandidate(BaseModel):
    key: str = Field(..., pattern=r"^[a-z_]+\.[a-z0-9_]+$")
    title: str
    content: str
    value: dict
    tags: list[str] = []
    evidence_message_ids: list[str]
    candidate_score: float = Field(..., ge=0.0, le=1.0)
```

### 7.4 Go 側スコープ (M2 着手分)

- Python から候補を受け取り、LLM 抽出で確信度を付与
- `UpsertByKey` で DB 更新
- 抽出元の `chat_messages.id` を `evidence` に保存

### 7.5 バッチ実行方式 (未決定)

§9.3 で 3 案を比較する。M2 では **Go goroutine タイマー (デフォルト案)** を採用予定だが、運用方針が確定するまで暫定。

### 7.6 完了条件 (T-13)

- [ ] `worker/src/usecase/extract_preferences.py` で 1 件以上の会話履歴から候補抽出 (pytest 1 件以上)
- [ ] `PreferenceCandidate` の pydantic スキーマで validate される
- [ ] Go 側で候補 → LLM → DB 更新の経路が 1 回流れる (integration テスト)
- [ ] 0 件入力 / 0 件出力 で例外を投げない
- [ ] LLM 出力のスキーマ検証失敗時に skip (preference-design.md §4.1)

---

## 8. 着手順序 (ストリーム A 内)

```
T-09 (Go usecase 骨格)
   ├─ T-10 (注入、T-09 が 0 件でも動くので並列着手も可)
   ├─ T-11 (CRUD ルート)
   │     └─ T-12 (Settings ページ)
   └─ T-13 (Worker 抽出、Go の UpsertByKey 完成後)
```

**推奨着手順 (上から)**:

1. **T-09** (Go usecase / repo / weight ロジック) ← まずここを固める
2. **T-10** (注入) と **T-11** (CRUD) を **並列着手** (T-09 完成後に各 1〜2 日)
3. **T-12** (Settings ページ) ← T-11 完了後
4. **T-13** (Worker 抽出ドラフト) ← T-09 完了後の任意タイミング (M2 中後半)

### 8.1 Phase 9 着手の起点 (5_final.md 残る要設計判断 2)

ロードマップでは「**T-09 完了直前に再判断**」と保留。本ドキュメントは:

- **手動 CRUD (T-11 / T-12) 先行で進める** ことを推奨
- 理由: 自動抽出 (T-13) は L 規模で M2 内完了が不確実。手動 CRUD なら UI が早く動き、フィードバックループが回る
- T-13 は M2 中後半着手 / M3 完了を許容 (5_final.md M2 完了条件と整合)

---

## 9. 残る要設計判断 (実装着手時に決着)

### 9.1 LLM 責務の最終確定 (§1.2 問題 A / B)

§2 推奨案を User Gate で承認すること。

### 9.2 T-13 worker 好み抽出のスコープ (5_final.md 残る要設計判断 3)

- 採用案: **`source: chat` のみ M2 着手**
- `source: accept_reject` は M3 で別タスク化

### 9.3 バッチ抽出の実行方式

| 案 | 利点 | 欠点 |
|----|------|------|
| **Go goroutine タイマー (推奨)** | 既存 backend プロセスで完結 / 設定が簡単 / 単一インスタンス前提なら確実 | 複数インスタンス時に重複実行 (ロックが必要) |
| 外部 cron (system) | 単純 / OS 任せ | デプロイ環境依存 / 起動順序の保証なし |
| Kubernetes CronJob | k8s 運用前提なら自然 | 現状 docker-compose 運用と乖離 |

M2 では **Go goroutine タイマー + Redis ロックで二重起動防止** を推奨。最終確定は T-13 着手時。

### 9.4 Codex MUST-5 の最終判断 (実装着手時)

- 5_final.md には MUST-5 を「採用」と記録済み (User Gate 承認済み)
- M2 計画段階では §2 のとおり**判断保留**
- T-10 着手前に案 A / 案 B のいずれを採用するかを確定し、5_final.md に補記する

---

## 10. 上位設計 (preference-design.md) への反映が必要な改訂

T-20 (design 同期) で以下を反映:

- §4.1 担当分担表: 「嗜好抽出 = Go Backend」 を **§2.1 推奨案に従い修正**
  - 推奨採用後の表現案: 「候補抽出 = Python worker (前処理 / embedding) / LLM 抽出 = Go Backend」
- §12 未決定事項: 「バッチ抽出の実行方式」を §9.3 で確定
- §11 依存関係図: 候補抽出ノード追加

---

## 11. M2 内 Phase 9 完了条件 (チェックリスト)

00-overview.md §5.1 と同じ:

- [ ] `internal/usecase/preference/` に Get / Create / Update / Delete / UpdateWeight の usecase が存在し、各 1 件以上の単体テスト green
- [ ] RLS 越境テストが 1 件以上 green
- [ ] `/api/v1/preferences` GET / POST / PATCH / DELETE が動作し Vitest 4 件以上 green
- [ ] `/settings/preferences` で一覧 / 削除 / weight 表示が動作 (Playwright 1 シナリオ green)
- [ ] LLM 呼び出し直前の preference fetch がスタブ化可能、好み 0 件で壊れない
- [ ] Worker `extract_preferences.py` が `source: chat` で 1 件以上の pytest green
- [ ] preference-design.md の責務境界が T-20 で反映済み

---

## 12. リスク

| リスク | 対策 |
|--------|------|
| §2 で保留した案 A / 案 B の判断が T-10 着手まで先延ばしされ続ける | T-10 着手日に必ず判断、それまでは T-09 / T-11 / T-12 で実装可能な範囲のみ進める |
| T-13 が M2 内完了せず M3 にまたぐ | 5_final.md の M2 完了条件は「ドラフト 1 経路で動く」まで。M3 へのスライドを許容 |
| Codex MUST-5 の不採用が後から問題化 | §2.3 にもう一度デメリットを書き起こした上で User Gate を取る |
| バッチ抽出の Redis ロックが効かず二重起動 | T-13 着手時に統合テストで複数インスタンス想定の振る舞いを確認 |
| Settings UI の楽観更新が DB 不整合を生む | T-12 で「失敗時のロールバック」を明示。E2E で削除失敗ケースをカバー (M2 内は最小限) |

---

## 13. 改訂履歴

- 2026-05-14: 初版作成 (00-overview.md と同時)
