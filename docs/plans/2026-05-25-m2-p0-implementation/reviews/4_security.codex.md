# Security Review (Codex)

## 要旨
- BLOCKER: 0 / MUST: 2 / NICE: 2

## 実行環境
- model: gpt-5.5 (reasoning_effort: medium)
- session: 019e5da5-2bc4-7290-9744-7c26fdce0d08
- tokens used: 100,229

## Codex output

**BLOCKER**

なし。

**MUST**

1. **4K エクスポートの濫用対策がこの差分内では確認できません。**
   `schema.ts` で `"4k"` を許可し、`route.ts` から `3840x2160` を Go backend に渡しています。認証・プロジェクト所有確認はありますが、4K は CPU/GPU/ストレージ/費用インパクトが大きいため、サーバー側でプラン権限、同時実行数、レート制限、キュー制限を必ず確認してください。Go 側で実装済みならそのテストまたは設定を紐付けるべきです。
   - 関連ファイル: `frontend/src/app/api/v1/export/schema.ts:9`, `frontend/src/app/api/v1/export/render/route.ts:83-84`

2. **分析結果 JSON を型だけで信頼しており、LLM/worker 出力の検証とサイズ制限がありません。**
   `analyze/[jobId]/result/[kind]/route.ts` は MinIO の raw JSON を返し、`analyze-api.ts` は `ShotsResult` としてキャストしています。その後 `panel-storyboard.tsx` で全件描画し、`cut_points_ms` をそのまま自動分割へ渡します。巨大配列、NaN、負値、異常に大きい ms による UI DoS や壊れたタイムライン生成を防ぐため、server または client で zod schema、配列上限、数値範囲、昇順/重複排除を入れてください。transcript の `segments` も同様です。
   - 関連ファイル: `frontend/src/app/api/v1/analyze/[jobId]/result/[kind]/route.ts:120`, `frontend/src/features/editor/domains/panels/services/analyze-api.ts:166`, `frontend/src/features/editor/domains/panels/components/panel-storyboard.tsx:37,102`

**NICE**

- `/api/v1/export/render` は Cookie 認証の POST なので、現状の `SameSite=Lax` で一般的なクロスサイト POST は抑えられますが、費用のかかる操作として `Origin` / `Sec-Fetch-Site` チェックや CSRF トークンを追加すると堅いです。
- `AnalyzeApiError` の本文を UI に出す経路があります。React がエスケープするため XSS には直結しませんが、非 404 は固定文言にして詳細はサーバーログへ寄せる方が情報漏えい耐性は上がります。
- XSS / SQL / コマンド / テンプレート注入、シークレット流出、暗号・乱数の新規リスクは、この差分からは見つかりません。Transcript text は React の通常テキスト描画で、`dangerouslySetInnerHTML` は使っていません。

## 補足

- jobId は `encodeURIComponent` でエンコードされており、パストラバーサル (`..`, `/`) のリスクは抑えられています。
- サーバールート側で認証後に `job.UserID === userId` と `job.Type === "analyze"` を確認しており、jobId 推測による他人の transcript/shots 取得はこの差分範囲では成立しません。
- シークレットスキャン (AKIA / sk- / ghp_ / xox[bp]- / PRIVATE KEY): 49 コミット差分から検出なし。
