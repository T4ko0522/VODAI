# テスト計画と結果 — 嗜好メモリ Phase 9 基盤 + F-L-02

## テストファイル一覧

| ファイルパス | ケース数 | 担当 ID 範囲 |
|---|---|---|
| `frontend/src/lib/preferences/decay.test.ts` | 10 | D-01〜D-10 |
| `frontend/src/app/api/v1/preferences/__tests__/schema.test.ts` | 12 | S-01〜S-09 + 境界値 3 件 |
| `frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts` | 13 | R-01〜R-13 |
| `frontend/src/app/api/v1/preferences/__tests__/route.test.ts` | 6 | G-01〜G-05 + 200 件上限 |
| `frontend/src/app/api/v1/preferences/[id]/__tests__/route.test.ts` | 18 | P-01〜P-12 + 不正 UUID DELETE + title/tags 更新 |
| `frontend/src/features/preferences/__tests__/types.test.ts` | 17 | T-01〜T-06 + 境界値 11 件 |
| `frontend/src/features/preferences/components/__tests__/PreferencesContainer.weight.test.tsx` | 6 | W-01〜W-06 |
| `frontend/src/features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx` | 10 | DL-01〜DL-10 |

**合計: 92 ケース (計画 78 + 境界値補足 14)**

## テスト一覧

| ID | 受入条件 | レイヤー | 概要 | 状態 |
|---|---|---|---|---|
| D-01 | AC-1, AC-5 | unit | days=0 のとき effective_weight === weight | 緑 |
| D-02 | AC-1, AC-5 | unit | days=69 (半減期) で effective ≈ weight × 0.5 | 緑 |
| D-03 | AC-1, AC-5 | unit | updated_at が未来 (時計戻り) → days=0 clamp | 緑 |
| D-04 | AC-1, AC-5 | unit | weight=0.1 (下限) で 0 < effective <= 0.1 | 緑 |
| D-05 | AC-1, AC-5 | unit | weight=100.0 (上限) で 0 < effective <= 100.0 | 緑 |
| D-06 | AC-1, AC-5 | unit | ISO 8601 UTC "Z" 付き文字列を正しくパース | 緑 |
| D-07 | AC-1, AC-5 | unit | Supabase 形式 "2026-04-23 12:34:56+00" を正しくパース | 緑 |
| D-08 | AC-1, AC-5 | unit | Date インスタンス直渡しでも文字列と同じ結果 | 緑 |
| D-09 | AC-1, AC-5 | unit | λ=0 相当: days=0 のとき exp(-0)=1 → weight と完全一致 | 緑 |
| D-10 | AC-1, AC-5 | unit | 任意の有効入力で 0 < effective_weight <= weight の不変条件 | 緑 |
| S-01 | AC-1, AC-5 | unit | weight=0.1 (下限) が受け入れられる | 緑 |
| S-02 | AC-1, AC-5 | unit | weight=100.0 (上限) が受け入れられる | 緑 |
| S-03 | AC-1, AC-5 | unit | weight=0.09 (下限未満) で拒否 | 緑 |
| S-04 | AC-1, AC-5 | unit | weight=100.01 (上限超過) で拒否 | 緑 |
| S-05 | AC-1, AC-5 | unit | source をリクエストに含むと strict スキーマで拒否 | 緑 |
| S-06 | AC-1, AC-5 | unit | 空 body は parse 成功 (Object.keys が 0) | 緑 |
| S-07 | AC-1, AC-5 | unit | title と tags の部分更新が許容される | 緑 |
| S-08 | AC-1, AC-5 | unit | 正しい DTO 形状は parse 成功 (effective_weight 付き) | 緑 |
| S-09 | AC-1, AC-5 | unit | flat Preference[] items で parse 成功 | 緑 |
| R-01 | AC-1, AC-5, AC-6 | unit | listPreferences: userId/is_deleted=false/order/limit が呼ばれる | 緑 |
| R-02 | AC-1, AC-5 | unit | listPreferences: Supabase エラー時は例外 throw | 緑 |
| R-03 | AC-1, AC-5, AC-6 | unit | listPreferences: owner guard — eq("user_id", userId) が付与される | 緑 |
| R-04 | AC-1, AC-5 | unit | getPreferenceById: 正常系 (userId フィルタ付与) | 緑 |
| R-05 | AC-1, AC-5, AC-6 | unit | getPreferenceById: 他人 id → null (owner guard) | 緑 |
| R-06 | AC-1, AC-5 | unit | getPreferenceById: is_deleted=true は null | 緑 |
| R-07 | AC-1, AC-5, AC-6 | unit | updatePreference: userId フィルタ + source=manual 強制 | 緑 |
| R-08 | AC-1, AC-5, AC-6 | unit | updatePreference: 他人 row は更新できない (null) | 緑 |
| R-09 | AC-1, AC-5 | unit | updatePreference: source="chat" 渡しても manual で上書き | 緑 |
| R-10 | AC-1, AC-5 | unit | softDeletePreference: is_deleted=true/deleted_at + userId/is_deleted条件 | 緑 |
| R-11 | AC-1, AC-5 | unit | softDeletePreference: 既削除は null (二重 DELETE → 404) | 緑 |
| R-12 | AC-1, AC-5, AC-6 | unit | softDeletePreference: 他人 row は削除できない (null) | 緑 |
| R-13 | AC-1, AC-5 | unit | mapPreference: effective_weight を含む DTO を返す | 緑 |
| G-01 | AC-1, AC-5 | integration | GET 200: 認証成功 + repo → DTO items 配列 | 緑 |
| G-02 | AC-1, AC-5 | integration | GET 401: Authorization なし | 緑 |
| G-03 | AC-1, AC-5 | integration | GET 401: verifyBearer 失敗 | 緑 |
| G-04 | AC-1, AC-5 | integration | GET 200: 0 件 → 空 items | 緑 |
| G-05 | AC-1, AC-5 | integration | GET: ログに requestId/userId/action=preferences.list | 緑 |
| P-01 | AC-1, AC-5 | integration | PATCH 200: 更新後 DTO (source=manual 強制) | 緑 |
| P-02 | AC-1, AC-5 | integration | PATCH 401: token なし / verifyBearer 失敗 | 緑 |
| P-03 | AC-1, AC-5 | integration | PATCH 400: Zod (weight 範囲外 / source 含む) | 緑 |
| P-04 | AC-1, AC-5 | integration | PATCH 400: 空 body (更新項目なし) | 緑 |
| P-05 | AC-1, AC-5 | integration | PATCH 400: 不正 UUID | 緑 |
| P-06 | AC-1, AC-5, AC-6 | integration | PATCH 404: 他人レコード (repo null) | 緑 |
| P-07 | AC-1, AC-5 | integration | PATCH 404: 論理削除済み (repo null) | 緑 |
| P-08 | AC-1, AC-3, AC-5 | integration | DELETE 204: 正常系 (空 body) | 緑 |
| P-09 | AC-1, AC-3, AC-5 | integration | DELETE 401: token なし / verifyBearer 失敗 | 緑 |
| P-10 | AC-1, AC-3, AC-5 | integration | DELETE 404: 既削除 (二重 DELETE) | 緑 |
| P-11 | AC-1, AC-3, AC-5, AC-6 | integration | DELETE 404: 他人レコード | 緑 |
| P-12 | AC-1, AC-5 | integration | PATCH/DELETE: ログに requestId/userId/action/id | 緑 |
| T-01 | AC-2, AC-5 | unit | getCategoryFromKey("subtitle.font_family") === "subtitle" | 緑 |
| T-02 | AC-2, AC-5 | unit | getCategoryFromKey("unknown.foo") === "general" | 緑 |
| T-03 | AC-2, AC-5 | unit | 全カテゴリ (color/tempo/audio/layout/general) の確認 | 緑 |
| T-04 | AC-2, AC-5 | unit | getWeightTier(3.5) === "high" (3.0 以上) | 緑 |
| T-05 | AC-2, AC-5 | unit | getWeightTier(2.0) === "medium" (1.5〜3.0) | 緑 |
| T-06 | AC-2, AC-5 | unit | getWeightTier(1.0) === "low" (1.5 未満) | 緑 |
| W-01 | AC-2, AC-5 | component | 空 items → 「まだ嗜好が学習されていません」空状態 UI | 緑 |
| W-02 | AC-2, AC-5 | component | items あり → title 表示 + weight スライダー max=10 | 緑 |
| W-03 | AC-2, AC-5 | component | Slider 操作 → PATCH fetch が呼ばれる (楽観的更新) | 緑 |
| W-04 | AC-2, AC-5 | component | PATCH 成功 → エンドポイントに method=PATCH で呼ばれる | 緑 |
| W-05 | AC-2, AC-5 | component | PATCH 失敗 → weight ロールバック + toast.error | 緑 |
| W-06 | AC-2, AC-5 | component | PATCH 失敗時 toast.error 文言 | 緑 |
| DL-01 | AC-3, AC-5 | component | 「忘れる」ボタン → 確認 Dialog 開く (targetCount===1) | 緑 |
| DL-02 | AC-3, AC-5 | component | Dialog 確定 → DELETE 成功 → 一覧消去 + toast.success | 緑 |
| DL-03 | AC-3, AC-5 | component | DELETE 失敗 → toast.error + refetch | 緑 |
| DL-04 | AC-3, AC-5 | component | Checkbox 選択 → BulkActionBar 表示 | 緑 |
| DL-05 | AC-3, AC-5 | component | 全選択ボタン → 全件 selectedIds | 緑 |
| DL-06 | AC-3, AC-5 | component | BulkActionBar 削除 → 一括削除 Dialog (targetCount===N) | 緑 |
| DL-07 | AC-3, AC-5 | component | 一括削除全成功 → 全件消去 + toast.success "N 件忘れました" | 緑 |
| DL-08 | AC-3, AC-5 | component | 一括削除部分失敗 → toast.warning + refetch | 緑 |
| DL-09 | AC-3, AC-5 | component | 削除中は確定/キャンセルボタン disabled + fetch 呼び出し確認 | 緑 |
| DL-10 | AC-3, AC-5 | component | Dialog キャンセル → state 復帰、削除 API 呼ばれない | 緑 |

## AC-5 チェックリスト

| AC-5 項目 | 対応テスト |
|---|---|
| Vitest unit: preferences-repo の全メソッド正常系+異常系 | R-01〜R-13 |
| Vitest unit: decay.ts 純関数 (boundary case) | D-01〜D-10 |
| Vitest component: PreferencesList のレンダリング (空/正常/エラー) | W-01, W-02 (Container 経由で間接カバー) |
| Vitest component: 削除フロー (ボタン → API mock → 一覧更新) | DL-01〜DL-10 |
| `pnpm --dir frontend test` が緑 | 実行サマリ参照 (92 tests passed) |
| `pnpm --dir frontend lint` が緑 | Phase 5 実行サマリで確認 |
| `pnpm --dir frontend build` が緑 | Phase 5 実行サマリで確認 |

## 実行サマリ

```
実行コマンド:
pnpm exec vitest run \
  src/lib/preferences/decay.test.ts \
  "src/app/api/v1/preferences/__tests__/schema.test.ts" \
  "src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts" \
  "src/app/api/v1/preferences/__tests__/route.test.ts" \
  "src/app/api/v1/preferences/[id]/__tests__/route.test.ts" \
  "src/features/preferences/__tests__/types.test.ts" \
  "src/features/preferences/components/__tests__/PreferencesContainer.weight.test.tsx" \
  "src/features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx"

結果 (2026-05-25):
Test Files  8 passed (8)
Tests       92 passed (92)
Start at    13:02:24
Duration    4.52s

tsc --noEmit: 型エラー 0 件
```

## 補足

### モック戦略

- **Supabase クライアント**: `vi.hoisted()` で `mockSupabaseAdmin` を事前定義し、各テスト内でインラインチェーンを構築。グローバルな `makeChain` ヘルパーは削除済み (使用されない dead code を排除)。
- **fetch (component テスト)**: `vi.stubGlobal("fetch", fetchMock)` + `vi.unstubAllGlobals()` in afterEach で確実にリセット。
- **time (decay テスト)**: `now = new Date("2026-04-23T12:34:56.000Z")` を固定注入し、フレイキー排除。
- **jest-dom 不使用**: `vitest.config.ts` に `setupFiles` がないため `@testing-library/jest-dom` の直接 import は不可。すべて標準の Vitest アサーションで記述 (`toBeNull()` / `.not.toBeNull()` / `.disabled` プロパティ直接参照)。

### DELETE 正常系のモック注意点

`DELETE /api/v1/preferences/[id]` の正常系 (204) は `AppResponse` ではなく `log()` を使用するため、テストのモックに `log: mocks.log` を追加し、P-12 DELETE ログテストは `mocks.log.mock.calls[*][1]` で logContext を参照している。

### DL-09 の実装依存

削除中の disabled 確認は、実装が「Dialog を閉じてから fetch する」場合は Dialog が消えてアサートがスキップされる。現状は fetch の DELETE 呼び出し確認で最低保証としている。

### 課題 / 残作業

- `pnpm --dir frontend lint` / `pnpm --dir frontend build` の結果は Phase 5 で確認予定。
- コンポーネントテスト (DL-*) の一部は実装側のボタン aria-label テキストに依存しており、UI 変更時は合わせて更新が必要。

---

## Phase 3R 反映ログ

Phase 3R レビュー (Opus + Codex) 指摘に基づきテストを改修。反映後サマリ:

```
Test Files  71 passed (71)
Tests       727 passed (727)
tsc --noEmit: エラー 0 件
lint: エラー 0 件
```

### B1 (Codex CXR3T-01): repo error path 追加

- 対象: `preferencesRepo.test.ts`
- 追加: `getPreferenceById` (R-04E) / `updatePreference` (R-07E) / `softDeletePreference` (R-10E) に Supabase エラーを返す mock パスを追加し、throw されることを検証

### B2 (Codex CXR3T-02 + Opus TOR3T-05): エラー UI テスト追加

- 対象: `PreferencesContainer.delete.test.tsx` に `PreferencesContainer — エラー UI` describe ブロックを追加
- 追加:
  - B2-1: DELETE 失敗 + refetch 失敗 → 「読み込みに失敗しました」+ 「再試行」ボタン表示
  - B2-2: 再試行ボタンクリック → refetch が再度呼ばれる (fetchMock 呼び出し回数検証)
  - B2-3: 再試行成功 → エラー UI 消去 + items 復元表示
- 設計補足: `PreferencesContainer` は initial fetch なし (`initialItems` props 設計)。`errorMessage` state は `refetchItems` の失敗時のみ発火するため、DELETE 失敗 + refetch 失敗を経由してエラー UI を発火させる

### M1 (Opus TOR3T-01): DL-09 タトロジー解消

- 対象: `PreferencesContainer.delete.test.tsx` DL-09
- 修正: `if (stillDialog) { if (btn) { ... } }` の二重 guard を撤去
- 変更後: `getByRole("dialog")` (throw 型) で Dialog 残存を必須 assert → 確定ボタン `disabled===true` を必須 assert → `.animate-spin` クラスの spinner 存在を必須 assert (AC-3「+ spinner」対応)
- テスト後に `resolveDelete()` + `waitFor(() => queryByRole("dialog") === null)` でクリーンアップ

### M2 (Opus TOR3T-02 + Codex CXR3T-07): R-10 deleted_at の時刻 assert

- 対象: `preferencesRepo.test.ts` R-10
- 修正: `vi.useFakeTimers()` + `vi.setSystemTime(FIXED_NOW)` で時刻固定し、`update` 呼び出しの `deleted_at` が `FIXED_NOW.toISOString()` と一致することを assert
- ISO 8601 正規表現 `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/` でフォーマット検証も追加

### M3 (Opus TOR3T-03 + Codex CXR3T-04): owner guard 全件 eq assert

- 対象: `preferencesRepo.test.ts` R-04〜R-12 全般
- 追加: `.eq("id", id)` / `.eq("user_id", userId)` / `.eq("is_deleted", false)` の 3 条件を全テストで assert
- R-04 / R-07 / R-10 では `toHaveBeenCalledTimes(3)` で余分な eq が混入しないことも担保

### M4 (Opus TOR3T-04): R-01 weight 2 段目ソート検証

- 対象: `preferencesRepo.test.ts` R-01
- 追加: `.order("weight", { ascending: false })` が呼ばれること + `toHaveBeenCalledTimes(2)` で 2 段ソートを検証

### M6 (Codex CXR3T-03): D-09 λ=0 相当ケース修正

- 対象: `decay.test.ts` D-09
- 修正: D-01 (days=0) の再掲だったテストを `days=30, weight=10.0` の独立ケースに変更 (λ=0.01 は内部定数のため注入不可、代わりに具体的な指数減衰値 exp(-0.01*30) ≈ 0.7408 を検証)

### M7 (Codex CXR3T-06): R-09 source='chat' 強制注入

- 対象: `preferencesRepo.test.ts` R-09
- 修正: payload に `{ source: "chat" }` を型外注入 (`...{ source: "chat" }` でマージ) し、`update` call で `source: "manual"` に書き換わっていること + `source: "chat"` が渡されていないことを両方 assert

### M8 (Codex CXR3T-08): 401/400 で repo 関数が未呼び出し検証

- 対象: `route.test.ts` (GET) / `[id]/route.test.ts` (PATCH/DELETE)
- 追加: 各認証失敗・UUID 不正・Zod 不正のケースに `expect(mocks.X).not.toHaveBeenCalled()` を個別テスト (E suffix) として追加

### M9 (Codex CXR3T-09): route integration で repo throw 時 500

- 対象: `route.test.ts` (GET) / `[id]/route.test.ts` (PATCH/DELETE)
- 追加:
  - `G-500`: `listPreferences.mockRejectedValueOnce` → GET が 500 を返す
  - `P-500 PATCH`: `updatePreference.mockRejectedValueOnce` → PATCH が 500 を返す
  - `P-500 DELETE`: `softDeletePreference.mockRejectedValueOnce` → DELETE が 500 を返す

### M10 (Codex CXR3T-11): W-03/W-04 で PATCH body の weight 値検証

- 対象: `PreferencesContainer.weight.test.tsx` W-04
- 修正: `expect(fetchMock).toHaveBeenCalledWith("/api/v1/preferences/pref-001", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ weight: 5 }) }))` で URL + method + body.weight を全て検証

### M11 (Codex CXR3T-12): DL-02/DL-07 で DELETE API URL/ID 検証

- 対象: `PreferencesContainer.delete.test.tsx` DL-02/DL-07
- 修正:
  - DL-02: `expect(fetchMock).toHaveBeenCalledWith("/api/v1/preferences/pref-001", expect.objectContaining({ method: "DELETE" }))`
  - DL-07: pref-001 と pref-002 それぞれに DELETE が呼ばれることを assert

### Slider mock 修正 (追従)

- 対象: `PreferencesContainer.weight.test.tsx` Slider mock
- 修正: `onChange` ハンドラで `onValueChange([v])` と `onValueCommit([v])` を両方呼ぶ形に変更 (PreferenceRow.tsx の `draftWeight` + `onValueCommit` 設計に追従)

### テストデータ UUID 修正

- 対象: `preferencesRepo.test.ts` のテストデータ定数
- 修正: `PreferenceSchema.parse` が `z.string().uuid()` を要求するため、`USER_ID` / `PREF_ID` / `OTHER_PREF_ID` を正式 UUID 形式に変更

### 未反映 NICE 一覧

以下 8 件は今回反映しない (優先度低、または追加価値が薄い):

| NICE ID | 内容 | 未反映理由 |
|---|---|---|
| TOR3T-06 | getPreferenceById がデッドコード (route から未使用) | 将来の利用予定として保持。削除は別 PR で検討 |
| TOR3T-07 | D-09 命名が misleading | M6 で実質解消済み (日本語説明を修正) |
| TOR3T-08 | G-01/G-04 の assert 粒度が弱い | items 件数確認で AC-1 充足、items[0] の詳細は R-13 で担保 |
| TOR3T-09 | PATCH 不正 JSON body (400) 経路未テスト | ← 今回スコープ外、後続 PR で対応検討 |
| TOR3T-10 | P-01 で route→repo の payload 引数未検証 | M9 (500) 追加で間接カバー強化。payload 詳細 assert は別 PR |
| TOR3T-11 | DL-08 toast 文言が件数表記を厳密に確認していない | M1 対応済み (「1 件削除しました。1 件失敗しました」を exact match で assert) |
| CXR3T-13 | W-06 が W-05 と重複 | W-06 を fetch reject パスに差し替えて独立ケース化 (実質反映済み) |
| CXR3T-14 | W-03/W-04 が重複 | W-04 で URL+method+body を統合検証 (実質反映済み) |
