# Impl Review (Opus)

## 要旨

- BLOCKER: 0 / MUST: 3 / NICE: 5
- 全体所感:
  - **セキュリティ / データ整合性は良好**。repo 全メソッドで `.eq("user_id", userId)` + (mutation 系は) `.eq("is_deleted", false)` の二段防御が実装され、PATCH の `source: "manual"` 強制も `repo.updatePreference` 内で `{ ...payload, source: "manual" }` の順で確実に上書きされている。DELETE は `NextResponse(null, { status: 204 })` で body なし、`softDeletePreference` の `.eq("is_deleted", false)` により再削除は 404 になり AC-1 充足。
  - **層責務 / 規約は概ね遵守**。route は `validate → auth → repo → response` の薄い形、SQL は repo に集約、`decay.ts` は副作用なしの純関数。Server Component / `"use client"` の分離も計画 R-5 通り。
  - **致命的な BLOCKER はないが、Slider の高頻度 PATCH 連発と楽観的更新の競合 (3I-OP-01) は実害が出やすく、MUST 級**。残りの MUST はサーバ側の防御線と `page.tsx` の null 仮定。
  - 計画書との差分は `schema.ts` の `.strict()` 採用 (申し送り 1 件) のみで、3_impl.md の自己申告と実コードの差異も実害なし。
- 申し送り: テストファイル lint 5 件 (at-tester 担当) と設計書 §9.1 追記 (at-doc-writer 担当) は本レビューのスコープ外。

---

## 指摘

### [MUST] 3I-OP-01 — `frontend/src/features/preferences/components/PreferenceRow.tsx:86` / `PreferencesContainer.tsx:27-79` Slider の drag 中に毎フレーム PATCH 発火 + 楽観的更新の競合

- **現状**: `Slider` の `onValueChange` は Radix Slider 仕様で **drag 中のすべての tick で発火** する。現実装ではこれを直接 `handleWeightChange` に渡しているため、ユーザーが 1 回 drag するだけで数十回の `fetch("PATCH /api/v1/preferences/:id")` が飛ぶ。
- さらに `handleWeightChange` は in-flight PATCH の順序を保証していない。先発の PATCH のレスポンスが後発の PATCH より後に到着すると、`setItems(current => current.map(item => (item.id === id ? data.item! : item)))` で **古いサーバ DTO で新しい楽観値を上書き** する競合が起きる。Slider 連打で UI 上のスライダー位置がレスポンス到着順に「巻き戻る」ように見える典型例。
- AC-2 「weight スライダーは `onChange` で楽観的更新 → `PATCH` API → 失敗時は元に戻す」を満たしてはいるが、AC 文言の `onChange` を「drag 終了時 1 回」と読むのが自然な解釈。drag 中の commit を要求してはいない。
- **推奨対応** (どちらか):
  1. **`onValueChange` → `onValueCommit` 切替**: Radix Slider の `onValueCommit` は pointerup / keyup の 1 回だけ発火。drag 中はローカル state だけ更新し、commit で PATCH を送る。コスト最小で 90% 解決。
  2. **debounce 200〜400ms + AbortController でリクエストキャンセル**: drag 中の中間値もある程度反映したい場合。`pendingIds` も同様に in-flight 1 件に絞る。
- 設計判断としてどちらを採るかは計画書に書かれておらず、本実装にも対処なし。本 PR で取り込まないなら少なくとも `5_final.md` の「未反映 MUST」へ申し送るべき。

### [MUST] 3I-OP-02 — `frontend/src/app/(authed)/settings/preferences/page.tsx:8,11` 非 null アサーション連鎖の前提が `(authed)/layout.tsx` で完全に保証されていない

- **現状**: `page.tsx` は `cookieStore.get("vodai_at")!.value` と `data.user!.id` の 2 つの非 null アサーションを使う。計画 P-06 で「layout が session gate を担うため page 側で二重チェックしない」が決定されており、page 側の追加チェック禁止自体は妥当。
- しかし `(authed)/layout.tsx` (L1-31) は `error` のみで `forbidden()` を発火し、`data.user === null` を弾いていない。Supabase JS の挙動上「`error === null` かつ `user === null`」は通常起きないが、型上は `User | null` であり、layout 側の防御は不完全。
- 結果として page.tsx の `data.user!.id` が `Cannot read properties of null` で 500 落ちする経路が型上は残る。
- **推奨対応**: page.tsx は変えず、**`(authed)/layout.tsx` 側で `if (error || !data.user) forbidden()` の null 防御を追加**。`verifyBearer` (`auth.ts:11`) は既に `data.user === null` を弾いており、API 経路と layout 経路で防御線が揃う。今回のスコープ外として申し送りでも可だが、本 PR 内に閉じる修正 (layout 1 行追加) を推奨。

### [MUST] 3I-OP-03 — `frontend/src/app/api/v1/preferences/route.ts` / `[id]/route.ts` Response DTO の Zod 検証が未実施

- **現状**: `schema.ts` に `PreferencesListResponseSchema` / `PreferenceResponseSchema` が定義されているが、route 内で `parse()` を通していない。GET / PATCH ともに `return AppResponse({ items })` / `return AppResponse({ item })` で生 DTO をそのまま返している。
- repo の `mapPreference` が型上 `Preference` を返すため runtime ズレは起きにくいが、`row.source as Preference["source"]` (preferencesRepo.ts:62) のキャストが「DB に未知の source 値が入り込んだ場合」に検出されない。`.claude/rules/nextjs_backend.md` の「出力: response DTO を定義して返す」自体は守れているが、`PreferenceSourceSchema` enum を持っているのに parse しないのは防御線が一段甘い。
- 計画 CXR2P-06 が「出力 Zod schema を `schema.ts` に追加」と書いており、定義したのに使わないのは整合性が悪い。
- **推奨対応**: route 末尾で `PreferencesListResponseSchema.parse({ items })` / `PreferenceResponseSchema.parse({ item })` を通して 500 で吸収する。または最低限 `mapPreference` 内で `PreferenceSchema.parse(...)` を呼ぶ。コスト小、安全側に倒れる。

### [NICE] 3I-OP-04 — `frontend/src/app/api/v1/preferences/schema.ts:10` `.strict()` は 3_impl.md の自己記述と乖離

- **現状**: 3_impl.md の Step 1 ログに「`.strict()` を適用せず、フィールドで `source` を含まない形」とあるが、実コードは `.strict()` 適用済。`.strict()` だと body に `source` や未知フィールドが来ると 400 になり、テスト S-05 と整合する側 (安全側) には倒れているため実害なし。
- **推奨対応**: 修正不要だが、3_impl.md の記述を「安全側に倒すため `.strict()` 採用に変更」と訂正するか、`5_final.md` で言及。`.strict()` で得られる「未知フィールド拒否」は明確なメリット。

### [NICE] 3I-OP-05 — `frontend/src/features/preferences/components/PreferencesList.tsx:80-84` `onToggleSelect` の冗長な等値判定

- **現状**:
  ```ts
  onToggleSelect={(next) => {
    if (next !== selectedIds.has(item.id)) {
      onToggleSelect(item.id);
    }
  }}
  ```
  `PreferenceCheckbox.tsx:15-17` が `Checkbox.onCheckedChange` を boolean に正規化して渡しており、Radix Checkbox 自体はクリックでトグルしか発火しないため `next !== selectedIds.has(item.id)` は事実上常に true。
- **推奨対応**: `onToggleSelect={() => onToggleSelect(item.id)}` に簡略化。冗長分岐は読者に「何かのケアが要るのか?」と誤解を与える。

### [NICE] 3I-OP-06 — `frontend/src/features/preferences/components/PreferenceRow.tsx:85` weight が 10 超のレコードを Slider 操作すると暗黙的に降格

- **現状**: API は weight 0.1〜100.0 を受けるが Slider UI は 0.1〜10.0 (計画 D の二重ルール)。weight 50 のレコードを表示すると `Math.min(item.weight, 10.0)` で thumb が 10 に張り付き、ユーザーが少しでも動かすと 10 (またはそれ未満) で PATCH されて値が大きく下がる。
- ユーザーの意図しない降格を招きやすい。
- **推奨対応**: Slider が clamp 状態のとき (`item.weight > 10`) は disabled にする、もしくは「現在値 N (10 を超えるため Slider 編集不可)」のラベルを出す。本 PR では機能を満たすため必須ではないが、UX の落とし穴として申し送り。

### [NICE] 3I-OP-07 — `frontend/src/features/preferences/components/PreferencesContainer.tsx:199-202` 部分失敗時の `setSelectedIds(new Set())` で全クリアは UX 整合が悪い

- **現状**: bulk delete の部分失敗時に成功 ID 分は `setSelectedIds` から既に削除されているが、その後の `await refetchItems()` の **後で** `setSelectedIds(new Set())` で全クリア。
- これだと「N 件中 M 件成功」のあとに「失敗した N-M 件の選択状態」も消えるため、ユーザーが「失敗した分だけ再選択して再試行」する流れが取れない。
- **推奨対応**: 失敗 ID の選択状態は残す。`setSelectedIds(prev => { const next = new Set(prev); for (const id of successIds) next.delete(id); return next; })` だけで十分。

### [NICE] 3I-OP-08 — `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts:87,104,126,147` `as unknown as` ダブルキャストの集中

- **現状**: `listPreferences` の `return ((data ?? []) as unknown) as PreferenceRow[];` (L87) は Supabase JS の `select(string)` 戻り値型推論が崩れる既知の問題への対処。`getPreferenceById` / `updatePreference` / `softDeletePreference` も `data as PreferenceRow | null` 等のキャスト。
- 3_impl.md にも「`GenericStringError[]` と推論される問題 → ダブルキャストで解消」と記述あり。runtime に影響はないが、`row.source as Preference["source"]` (`preferencesRepo.ts:62`) と合わせて型安全性が一段下がる。
- **推奨対応**: Supabase の `.returns<PreferenceRow[]>()` を `select(...).returns<PreferenceRow[]>()` の形で使うと unknown 経由のダブルキャストを避けられる (Supabase JS 公式パターン)。本 PR で必須ではないが、後続 PR で他 repo と一緒に揃えると良い。

---

## 補足

### 確認済 (BLOCKER / MUST に該当しないと判断したもの)

- **owner guard 全メソッド付与**: `listPreferences` / `getPreferenceById` / `updatePreference` / `softDeletePreference` の全 query に `.eq("user_id", userId)` 付与済、mutation 系は `.eq("is_deleted", false)` も付与。設計通り (CXR2P-13)。
- **PATCH source 強制 manual**: `updatePreference` の `.update({ ...payload, source: "manual" })` 順で確実に上書き (payload より後)。リクエストボディに source が来ても `PatchPreferenceRequestSchema.strict()` で 400、仮に通っても repo で上書き、の二段防御 (設計判断 E)。
- **DELETE 204 + body なし**: `new NextResponse(null, { status: 204 })` + `log()` で記録、AppResponse は使わない実装。BLOCKER 1 修正済を確認 (3_impl.md「BLOCKER 1 修正」)。
- **二重削除 404**: `softDeletePreference` が `.eq("is_deleted", false)` 条件で UPDATE するため 0 行返り、route で 404。
- **`decay.ts` 純関数性**: `Date` 化 / `Math.max(0, days)` clamp / λ=0.01 / 結果 `0 < effective <= weight` 保証、すべて計画 P-05 / CXR2P-14 通り。
- **`(authed)` layout 経由の session gate**: `page.tsx` で `unauthorized()` を呼ばず layout に委譲する形は計画 P-06 通り (ただし MUST 3I-OP-02 で layout 側の null 防御強化を提案)。
- **`"use client"` 必要最小限**: `Container` / `Row` / `Checkbox` / `Dialog` / `BulkActionBar` / `List` (Accordion が Radix のため) に限定。`page.tsx` / `layout.tsx` / `EmptyState.tsx` は Server Component。
- **boolean prop 命名**: `isOpen` / `isChecked` / `isPending` / `isDeleting` 等、規約通り。`open` / `loading` 単体名なし。
- **Accordion の key**: `key={category}` (安定値) で index key 違反なし、Row も `key={item.id}`。
- **shadcn 改造なし**: `accordion.tsx` / `checkbox.tsx` / `slider.tsx` / `dialog.tsx` は vendor のまま、wrapper (`PreferenceCheckbox`) で挙動拡張する形を採用 (規約 R-5)。

### スコープ遵守 (AC-7) 確認

- Go backend / Python worker のソース変更なし (`git status` で `backend/` / `worker/` 配下に変更なし)。
- LLM 経路の削除意図検出を実装していない (Container 内に LLM 呼び出しなし、chat 系コードに preferences 参照追加なし)。
- F-L-01 / F-L-03 / F-L-04 / F-K-02 のコード追加は確認した範囲でなし (本 PR は F-L-02 + Phase 9 基盤に限定)。

### 申し送り (本レビュー対象外)

- テストファイルの lint 5 件 (`preferencesRepo.test.ts` の unused vars / `PreferencesContainer.delete.test.tsx` の `max-statements-per-line`) は at-tester 担当領域。3_impl.md でも明示済。
- 設計書 `docs/design/preference-design.md` §9.1 への追記 (CXR2P-02 / 03) は at-doc-writer 担当。
- AC-8 (コミット粒度 / gitmoji) は現時点で未コミット (`git status` で全ファイルが untracked / modified のまま) のため評価不能。最終コミット時に確認すべき。
