# Test Review (Opus)

レビュー対象: 嗜好メモリ Phase 9 基盤 + F-L-02 のテスト一式 (92 ケース、Vitest 全緑)。

レビュー方針:
- 「無いテストの指摘」「タトロジー (= 常に通る) 構造のテスト」「assert 粒度が AC を満たしていないテスト」を最優先。
- 緑であってもリグレッション検出力に穴があれば MUST。
- Codex 票とは独立に評価。

## 要旨

- BLOCKER: 0 / MUST: 5 / NICE: 6
- 主要な懸念:
  1. **DL-09 (削除中 disabled) が二重 if のガード構造になっており、実装が Dialog を即閉じても緑になる**。AC-3 の「削除中はボタンが disabled + spinner」が実質テストされていない。
  2. **R-10 (softDeletePreference) が `deleted_at` のセットを未検証**。AC-1 の論理削除要件 (`deleted_at = now()`) のリグレッション検出力が無い。
  3. **R-04〜R-12 全般で「`.eq("id", id)` が呼ばれたか」「`.eq("is_deleted", false)` が呼ばれたか」の引数アサートが欠落**。owner guard 検証が `user_id` 片面のみで、`.eq("id", ...)` を落とすリグレッション (= 全件操作 / 他人 row 流出) を検出できない。
  4. **R-01 で `.order("weight", { ascending: false })` (2 段目ソート) が未検証**。Plan §2 追加判断 G で明文化された仕様。
  5. **AC-5「`PreferencesList` のエラー状態」テストが事実上欠落 (実装側にもエラー UI が無い)**。AC 文言と実装/テストの三者が乖離しており、設計書整合 (AC-4) としても処理が必要。

## 受入条件カバレッジ

| AC 項目 | カバー先 | 状態 |
|---|---|---|
| AC-1 GET 一覧 (effective_weight 込み) | G-01〜G-05, R-01〜R-03, R-13 | 概ね充足。order の 2 段目未検証 (TOR3T-04) / G-01 content assert 弱 (TOR3T-08) |
| AC-1 PATCH (weight/title/content/tags + source manual 強制) | P-01〜P-07, R-07〜R-09, S-01〜S-07 | source 強制は緑だが、route → repo に payload 全項目が抜けなく流れていることの assert が弱い (TOR3T-10) |
| AC-1 DELETE (soft delete, 204) | P-08〜P-12, R-10〜R-12 | `deleted_at = now()` 未検証 (TOR3T-02) |
| AC-1 Zod 400 / 401 / 404 網羅 | S-01〜S-09, P-02/P-03/P-04/P-05/P-06/P-07, G-02/G-03 | JSON parse 失敗の 400 経路は未通 (TOR3T-09) |
| AC-1 ログ (requestId/userId/action) | G-05, P-12 | 充足 |
| AC-2 ページ認証 (unauthorized) | (未テスト — Server Component / layout 経路) | スコープ外で OK |
| AC-2 カテゴリ別アコーディオン | T-01〜T-03, W-02 | 充足 |
| AC-2 weight スライダー 0.1〜10.0 + 楽観的更新 + ロールバック | W-02〜W-06 | 充足 |
| AC-2 空状態 UI | W-01 | 充足 |
| AC-2 ローディング / **エラー状態** | (エラー状態 UI 自体が未実装、テスト無し) | TOR3T-05 (エラー UI の方針確定が必要) |
| AC-3 単体「忘れる」ボタン → Dialog → DELETE → 一覧消去 | DL-01〜DL-03 | 充足 |
| AC-3 一括削除 (チェックボックス → 「選択を削除」→ Dialog → 連続 DELETE) | DL-04〜DL-08 | 充足 (toast 文言 assert 弱 = TOR3T-11) |
| AC-3 sonner toast | DL-02 / DL-07 / DL-08 | 充足 |
| AC-3 **削除中は disabled + spinner** | DL-09 | **タトロジー構造 (TOR3T-01)** |
| AC-3 失敗時 refetch | DL-03, DL-08 | 充足 |
| AC-5 repo 全メソッド 正常+異常 | R-01〜R-13 | TOR3T-02 / TOR3T-03 で部分穴 |
| AC-5 decay 純関数 boundary | D-01〜D-10 | 充足 (D-09 命名 misleading = TOR3T-07) |
| AC-5 PreferencesList 空 / 正常 / **エラー** | W-01 / W-02 / **(無)** | TOR3T-05 |
| AC-5 削除フロー | DL-01〜DL-10 | TOR3T-01 を除き充足 |

## 指摘

### [MUST] TOR3T-01 — DL-09 が二重 if で常に通る (タトロジー)

**対象**: `frontend/src/features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx:307-354`

**指摘**:
DL-09 は「削除中 (`isDeleting=true`) はダイアログ内の確定ボタンが disabled」を検証する重要なテストだが、本体が:

```ts
const stillDialog = screen.queryByRole("dialog");
if (stillDialog) {
  const btn = within(stillDialog).queryByRole(...) as HTMLButtonElement | null;
  if (btn) {
    expect(btn.disabled).toBe(true);
  }
}
```

という二重 if になっており、**Dialog が存在しない / ボタンが見つからない場合は assert がスキップされ緑のまま通る**。3_test.md 末尾「DL-09 の実装依存」自身が「Dialog を閉じてから fetch する場合は assert がスキップされる」と申し送りしているが、AC-3「削除中はボタンが disabled + spinner」の唯一のテストがこの状態である以上、**実装が `setIsDeleting(true)` を await の後ろに移動する / Dialog を fetch 前に閉じるなどのリグレッションを検出できない**。実装の現状 (setIsDeleting(true) → await → finally で閉じる) なら Dialog は確実に開いているため、if は本来不要。

**推奨対応**:
- if を取り除き、`expect(dialogStillOpen).not.toBeNull()` + `expect(confirmBtn.disabled).toBe(true)` を必須 assert にする。
- 追加で spinner (`Loader2.animate-spin` の存在) も検証 (AC-3 文言「+ spinner」)。例えば `expect(within(dialog).querySelector(".animate-spin")).not.toBeNull()`。
- DL-09 が落ちる前提でテストを書き直し、現実装が green になることを確認する (Red → Green 確認)。

---

### [MUST] TOR3T-02 — R-10 で `deleted_at` のセットが未検証

**対象**: `frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts:243-263`

**指摘**:
AC-1 は「`is_deleted = true`, `deleted_at = now()` を設定」を要求しているが、R-10 の assert は:

```ts
expect(chain.update).toHaveBeenCalledWith(
  expect.objectContaining({ is_deleted: true }),
);
```

のみで `deleted_at` の存在および型 (ISO 8601 文字列) を検証していない。実装が `deleted_at` を漏らす / 別フィールド名にする / Date オブジェクトのまま渡す等のリグレッションが緑のまま通過してしまう。

**推奨対応**:
```ts
expect(chain.update).toHaveBeenCalledWith(
  expect.objectContaining({
    is_deleted: true,
    deleted_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
  }),
);
```
あるいは `expect.any(String)` でも可。型を Date のまま渡している実装エラーは ISO 文字列 regex の方が確実に拾える。

---

### [MUST] TOR3T-03 — R-04〜R-12 全般で id 条件 / is_deleted 条件のアサートが欠落 (owner guard 片面)

**対象**: `frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts:123-298` (R-04〜R-12)

**指摘**:
`getPreferenceById` / `updatePreference` / `softDeletePreference` の実装はいずれも `.eq("id", id).eq("user_id", userId).eq("is_deleted", false)` の **3 条件すべて** を必須として付与している (preferencesRepo.ts:95-97, 115-118, 137-139)。テスト側は `eq("user_id", userId)` のみを assert しており、以下が未検証:

- R-04 (getPreferenceById 正常): `.eq("id", id)` 未検証
- R-05 (getPreferenceById 他人 id → null): `.eq("id", "other-pref-id")` 未検証 — id 条件を実装が落とすと「user_id 先頭 1 件」が返るリグレッション
- R-06 (削除済 → null): `.eq("id", id)` 未検証 (is_deleted は検証あり)
- R-07 / R-09 (updatePreference): `.eq("id", PREF_ID)` 未検証 — id 条件を落とすと **全件 update** という致命的リグレッション
- R-08 (他人 row update): `.eq("id", "other-pref-id")` 未検証
- R-12 (他人 row delete): `.eq("id", "other-pref-id")` 未検証

Plan §6 R-3 (CXR2P-13) で「全メソッド必須条件、テストで他人レコード非取得/非更新/非削除を必須検証」と明示されているが、`id` が抜けると owner guard 検証は片面のみで、Supabase クエリビルダ依存のセキュリティ要件として不十分。

**推奨対応**:
R-04 / R-05 / R-06 / R-07 / R-08 / R-09 / R-10 / R-12 のすべてで 3 条件を assert:
```ts
expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID);
expect(chain.eq).toHaveBeenCalledWith("user_id", USER_ID);
expect(chain.eq).toHaveBeenCalledWith("is_deleted", false);
```
update 系では `expect(chain.eq).toHaveBeenCalledTimes(3)` で「余計な eq が混入していないこと」も担保すると、より強い検証になる。

---

### [MUST] TOR3T-04 — R-01 で 2 段目ソート `order("weight", desc)` が未検証

**対象**: `frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts:51-88`

**指摘**:
実装は `.order("updated_at", { ascending: false }).order("weight", { ascending: false })` の 2 段ソートを行っている (preferencesRepo.ts:79-80)。R-01 は `expect(orderFn).toHaveBeenCalledWith("updated_at", { ascending: false })` のみで、weight 2 段目を検証していない。Plan §2 追加判断 G で明文化された仕様 (NICE 課題 CXR2P-04) なので、テストでガードしておくべき。

**推奨対応**:
```ts
expect(orderFn).toHaveBeenCalledWith("updated_at", { ascending: false });
expect(orderFn).toHaveBeenCalledWith("weight", { ascending: false });
expect(orderFn).toHaveBeenCalledTimes(2);
```

---

### [MUST] TOR3T-05 — AC-5 / AC-2「PreferencesList のエラー状態」テストが欠落 (実装にもエラー UI 無し)

**対象**: 該当テスト無し / `frontend/src/features/preferences/components/PreferencesList.tsx`、`PreferencesContainer.tsx`、`page.tsx`

**指摘**:
- AC-2「ローディング / エラー状態が明示的」
- AC-5「Vitest component: `PreferencesList` のレンダリング (空状態 / 正常 / **エラー**)」

の両方が「エラー状態」を要求しているが、

1. `PreferencesContainer` / `PreferencesList` / `PreferencesEmptyState` のいずれにもエラー UI が実装されていない (空状態のみ)。
2. `page.tsx` は Server Component で `listPreferences` 失敗時の try/catch も無く、Next.js デフォルトのエラーバウンダリ任せ。
3. 3_test.md AC-5 チェックリストでは「エラー状態は DL-03 の refetch 失敗 = `toast.error` で間接カバー」と扱っている読み方も可能だが、これは「データ取得失敗」とは性質が異なる (削除失敗 toast はエラー UI ではない)。

「PreferencesList 自体は props のみで描画する Presentational で、エラー状態は Server Component 側で扱う設計だからテスト対象外」が結論であれば、それを 3_test.md または 5_final.md に明示し、AC-5 文言の解釈を確定すべき。あるいは AC-4 (設計書整合) で AC を更新し「エラー UI は M3 以降」と書き残す。

**推奨対応**:
- 設計の意図確認: 「エラー状態 UI は本 PR 非スコープ」なら 0_acceptance.md AC-2 / AC-5 を更新 (= 設計書整合の責務範囲)。
- 「本 PR でカバーすべき」なら、`page.tsx` に `try/catch` + エラー UI コンポーネント追加 + 対応する Vitest コンポーネントテスト追加。
- どちらにせよ at-doc-writer / 5_final.md で扱いを明示する必要がある。

---

### [NICE] TOR3T-06 — getPreferenceById が現状 route から呼ばれていない (デッドコード or テスト固定不足)

**対象**: `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts:90-105`、`frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts:123-174`

**指摘**:
R-04〜R-06 で `getPreferenceById` をテストしているが、本 PR の route 内 (`route.ts` / `[id]/route.ts`) で `getPreferenceById` を呼ぶ箇所が存在しない (YAGNI 違反候補)。`.select(PREFERENCE_SELECT)` の列指定など、仕様の固定としてはテストが有効だが、利用箇所が無ければ「将来のための実装」=デッドコードとして AC-7 (スコープ遵守) に抵触する懸念がある。

**推奨対応**:
- 本 PR スコープを優先するなら `getPreferenceById` を repo から削除し、R-04〜R-06 もそれに合わせて整理。
- 残すなら 5_final.md で「次フェーズで利用予定」と明記し、テストで `.select(PREFERENCE_SELECT)` の列指定を assert に含める (現状 select 引数は未検証)。

---

### [NICE] TOR3T-07 — D-09 の名前 `λ=0 相当` が誤解を招く

**対象**: `frontend/src/lib/preferences/decay.test.ts:88-93`

**指摘**:
テスト名「`PREFERENCE_DECAY_LAMBDA=0.01` のとき exp(-0 × days)=1 なので days=0 のとき weight と完全一致」は「days=0」シナリオの再掲であり、λ=0 のテストではない (λ は定数 0.01 で固定)。D-01 とほぼ重複している。

**推奨対応**:
- D-09 を「`PREFERENCE_DECAY_LAMBDA` を引数注入できる future-proof 構造にする」or 削除して D-01 と統合。コメントで「λ=0 はリザーブ (将来 getter 注入時に検証)」と書く方が誠実。

---

### [NICE] TOR3T-08 — G-01 / G-04 / 200 件テストの assert 粒度が弱い

**対象**: `frontend/src/app/api/v1/preferences/__tests__/route.test.ts:83-144`

**指摘**:
- G-01: `expect(body.items).toHaveLength(1)` のみで、`items[0].id` / `items[0].source` / `effective_weight` が DTO 形状で返っているかを検証していない。
- G-04: 同様に 0 件確認のみ。
- 「200 件取得」テスト: `mapPreference` を identity に差し替えているため、effective_weight の付与は検証されていない (`mapPreference` の単体テストは R-13 でカバー)。

**推奨対応**:
```ts
expect(body.items[0]).toMatchObject({
  id: PREF_ROW.id,
  source: "manual",
  effective_weight: expect.any(Number),
});
```

---

### [NICE] TOR3T-09 — PATCH JSON parse 失敗 (400 "JSON が不正です") 経路が未テスト

**対象**: `frontend/src/app/api/v1/preferences/[id]/route.ts:59-65` / `[id]/__tests__/route.test.ts`

**指摘**:
route は `await request.json().catch(() => null)` で 400 を返す独立パスを持つが、これに対応するテストが無い。`makeReq` を拡張して `json: () => Promise.reject(new SyntaxError("invalid"))` を渡せば再現可能。

**推奨対応**:
1 ケース追加で OK:
```ts
it("PATCH 400: 不正 JSON body", async () => {
  const req = makeReq({});
  (req as any).json = () => Promise.reject(new SyntaxError("invalid"));
  const res = await PATCH(req, makeParams("id", PREF_ID));
  expect(res.status).toBe(400);
});
```

---

### [NICE] TOR3T-10 — P-01 で route → repo の payload 引数が未検証

**対象**: `frontend/src/app/api/v1/preferences/[id]/__tests__/route.test.ts:159-186`

**指摘**:
P-01 は `body: { weight: 3.0 }` を投げて status 200 を確認しているが、`updatePreference` が `(PREF_ID, USER_ID, { weight: 3.0 })` で呼ばれたかを assert していない。route が weight を捨てる / 別名で渡す / userId を取り違えるリグレッションを検出できない。

**推奨対応**:
```ts
expect(mocks.updatePreference).toHaveBeenCalledWith(
  PREF_ID,
  USER_ID,
  { weight: 3.0 },
);
```
title / tags 変形版でも同様の assert を追加。

---

### [NICE] TOR3T-11 — DL-08 部分失敗の toast 文言 assert が弱い

**対象**: `frontend/src/features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx:299-303`

**指摘**:
実装は `"${successIds.length} 件削除しました。${failCount} 件失敗しました"` を出すが、テストは `stringContaining("件削除しました")` のみ。1 件成功 / 1 件失敗の件数表記が逆転 (0 件成功 / 2 件失敗を 2 件削除と誤表示) するリグレッションを検出できない。

**推奨対応**:
```ts
expect(toast.warning).toHaveBeenCalledWith("1 件削除しました。1 件失敗しました");
```
(または `expect.stringMatching(/1\s*件削除しました.*1\s*件失敗/)`)

---

## 補足観点ごとの所感

### A. AC-5 網羅性
- 計画 §3 の 71 ケースに対し、実装 92 ケースで境界値 + 削除フローを補強できている (S-02/S-04/W-02/DL-09 等)。基本網羅は良好。
- 抜け: TOR3T-04 (weight 2 段目 order)、TOR3T-05 (エラー UI)、TOR3T-09 (JSON parse 失敗)。

### B. テストの自己検証性
- 1 テスト 1 検証は概ね守られている。1 件 P-02 が「token なし」「verifyBearer 失敗」を別 it ブロックに分けており丁寧。
- 弱点は assert 粒度: TOR3T-08 / TOR3T-10 / TOR3T-11 のように `toHaveLength` や `stringContaining` の薄い検証が残っている。

### C. モック妥当性
- Supabase クライアントは `vi.hoisted` ではなく単純な `vi.fn()` を `vi.mock` 内で参照する構造だが、テスト隔離は `afterEach(vi.clearAllMocks)` で確保されている。OK。
- route テストでは `vi.hoisted` パターンで mocks を集中管理 + `appResponse` の挙動を実 Response に近づける薄い実装で良好。
- fetch mock は `vi.stubGlobal` + `vi.unstubAllGlobals()` でクリーンアップ。フレイキー耐性 OK。
- **本物の Supabase に当たる経路は無い** (security 観点)。

### D. フレイキー耐性
- `setTimeout` 待ち / `time.Sleep` 相当のない。
- `waitFor` / `userEvent.setup` で非同期を扱っており、順序依存もテスト内で完結。
- `Date` も `FIXED_NOW` を渡して固定。`mapPreference` の `now = new Date()` デフォルトに依存するテストは無い (R-13 が `expect.any(Date)` で吸収)。OK。

### E. owner guard / セキュリティ検証
- R-03 / R-05 / R-08 / R-12 で「他人レコード非取得/非更新/非削除」の null 返却は検証している (Plan §6 R-3 / CXR2P-13 充足部分)。
- ただし TOR3T-03 のとおり、`.eq("id", id)` および `.eq("is_deleted", false)` の検証が欠けており「Supabase 側で正しいクエリが組まれている」ことの保証が片面 (user_id 側のみ)。R-04〜R-12 全体で対処が必要。
- route テストは 401 / 404 / Zod 400 のステータスコードは網羅されている (G-02/G-03, P-02/P-03/P-04/P-05/P-06/P-07, P-09/P-10/P-11)。

### F. decay テスト
- λ=0 (= 数学的に exp(0)=1) / days=0 / 半減期 69 日 / 負値 clamp / TZ (Z 付き、Supabase 形式、Date 入力) / 上下限 / 不変条件 (0 < effective <= weight)、すべて押さえている。
- D-09 の命名のみ misleading (TOR3T-07)。

### G. component test の妥当性
- W-02 で weight スライダー max=10 を検証 (UI 0.1〜10.0 制約)、S-02 で API 100.0 まで許容を検証。両者が補完して AC-2 を充足。
- 楽観的更新 rollback は W-05 で「ロールバック後の value が元値に戻る」を waitFor で確認、妥当。
- 一括削除 `Promise.allSettled` は DL-07 / DL-08 でカバー。部分失敗の挙動 (refetch + warning) も検証あり。
- 空状態は W-01 / DL-10 で間接的に確認。
- 唯一の重大弱点が **DL-09 のタトロジー構造 (TOR3T-01)**。

## 重複・冗長性

- D-01 と D-09 が実質同じ (TOR3T-07 で言及)。
- S-06 「空 body が strict スキーマで成功する」は schema 側の挙動を検証する一方、route 側で 400 になることは P-04 で検証されており、関心の分離は妥当。
- P-02 / P-09 の 401 系で同一 expect が複数 it に分かれているが、auth 失敗の各経路を分けたい意図が明確で許容範囲。

## 総評

- Definition of Done 観点で「BLOCKER 0」は達成可能と判定 (BLOCKER 指摘なし)。
- ただし MUST 5 件は **AC-1 / AC-3 / AC-5 の根幹ガード** に対応するため、at-tester に修正を委譲することを推奨。
- DL-09 (TOR3T-01) は特に「テストはあるが何も保証していない」典型例で、放置すると AC-3「削除中 disabled」のリグレッションを将来取りこぼす。優先度高。
- TOR3T-03 (id 条件 assert 不足) は owner guard 検証の片面化で、セキュリティ要件として重要。R-04〜R-12 で一括対処すると一貫する。
- TOR3T-05 (エラー UI) はテストの問題というより設計と AC の整合問題で、5_final.md / 設計書側で処理する選択肢もある。
