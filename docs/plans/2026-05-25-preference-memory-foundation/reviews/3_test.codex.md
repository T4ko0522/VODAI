# Test Review (Codex)

## 要旨

- BLOCKER: 2 / MUST: 11 / NICE: 2

## Codex 所見

**サマリ: BLOCKER 2 / MUST 11 / NICE 2**

(注: MUST は CXR3T-03〜CXR3T-12 の 10件 + CXR3T-11 相当を含め計 11件。Codex 出力では MUST 8 と記載されているが、全指摘を数えると MUST は CXR3T-03 〜 CXR3T-12 の 10件となる)

## 指摘一覧

### CXR3T-01
- **対象ファイル + テストID**: `preferencesRepo.test.ts` / R-01〜R-13
- **判定**: BLOCKER
- **指摘内容**: AC-5 は `preferences-repo` の「全メソッドに対し正常系 + 異常系 Supabase エラー / 認可エラー」を要求しているが、Supabase エラーを検証しているのは `listPreferences` の R-02 のみ。`getPreferenceById` / `updatePreference` / `softDeletePreference` の Supabase error path が未検証。
- **推奨対応**: 各 repo メソッドで `{ data: null, error }` または `maybeSingle` error を返すケースを追加し、期待どおり throw / null / エラー変換されることを検証する。

### CXR3T-02
- **対象ファイル + テストID**: `PreferencesContainer.weight.test.tsx` / W-01, W-02
- **判定**: BLOCKER
- **指摘内容**: AC-5 は `PreferencesList` のレンダリング「空状態 / 正常 / エラー」を要求しているが、実際は `PreferencesContainer` 経由の空・正常のみ。リスト表示のエラー状態が未カバー。
- **推奨対応**: `PreferencesList` そのもの、または Container 経由で一覧取得エラー状態を発生させ、エラー UI が表示されるテストを追加する。AC の記載が `PreferencesList` 固有なら直接 component test にする。

### CXR3T-03
- **対象ファイル + テストID**: `decay.test.ts` / D-09
- **判定**: MUST
- **指摘内容**: D-09 は「λ=0 相当」としているが、実際には `PREFERENCE_DECAY_LAMBDA=0.01` のまま `days=0` を検証しているだけ。AC-5 の boundary case `λ=0` を直接カバーしていない。
- **推奨対応**: `calculateEffectiveWeight` が λ を注入可能な設計なら λ=0 を直接渡す。定数固定なら、AC 側から λ=0 を削るか、内部ヘルパーを分離して λ=0 を検証可能にする。

### CXR3T-04
- **対象ファイル + テストID**: `preferencesRepo.test.ts` / R-04, R-07, R-10
- **判定**: MUST
- **指摘内容**: `getPreferenceById` / `updatePreference` / `softDeletePreference` で対象 `id` フィルタが付いていることを明示検証していない。`user_id` guard は確認しているが、id 条件が欠落しても一部テストは通り得る。
- **推奨対応**: 各テストで `expect(chain.eq).toHaveBeenCalledWith("id", PREF_ID)` を追加し、`user_id` / `is_deleted` と併せて絞り込み条件を検証する。

### CXR3T-05
- **対象ファイル + テストID**: `preferencesRepo.test.ts` / R-03
- **判定**: MUST
- **指摘内容**: R-03 は「他人の row が返ってきても owner guard」としているが、mock が他人 row を返しても結果の排除は検証していない。実質 `.eq("user_id", userId)` が呼ばれたことだけの実装依存テスト。
- **推奨対応**: Supabase mock 側で `eq` 条件に応じて返却データを変える、または結果に他人 row が混入しないことを検証する。少なくとも `result` を assert する。

### CXR3T-06
- **対象ファイル + テストID**: `preferencesRepo.test.ts` / R-09
- **判定**: MUST
- **指摘内容**: テスト名は「source='chat' を渡しても manual で上書き」だが、実際の呼び出しでは `{ weight: 2.0 }` しか渡していない。`source: "chat"` 入力の防御を検証できていない。
- **推奨対応**: 型外入力を検証したいなら `as unknown as` などで `source: "chat"` を含めた payload を渡し、`update` に `source: "manual"` が入ること、`chat` が残らないことを確認する。

### CXR3T-07
- **対象ファイル + テストID**: `preferencesRepo.test.ts` / R-10
- **判定**: MUST
- **指摘内容**: テスト名では `deleted_at=now` を検証するとしているが、assert は `is_deleted: true` のみ。時刻固定もなく、`deleted_at` の存在・形式・現在時刻との関係が未検証。
- **推奨対応**: `vi.setSystemTime()` で時刻を固定し、`update` payload に `deleted_at` が固定 ISO 時刻で入ることを assert する。必要なら `vi.useFakeTimers()` / `vi.useRealTimers()` を afterEach で管理する。

### CXR3T-08
- **対象ファイル + テストID**: `route.test.ts` / G-02, G-03, P-02, P-03, P-04, P-05, P-09
- **判定**: MUST
- **指摘内容**: 401/400 のエラーパスで、repo 層の関数が呼ばれていないことを検証していない。認証・バリデーション前に副作用が走っても status だけなら通る可能性がある。
- **推奨対応**: 認証失敗・UUID 不正・Zod 失敗・空 body の各ケースで `listPreferences` / `updatePreference` / `softDeletePreference` が未呼び出しであることを追加 assert する。

### CXR3T-09
- **対象ファイル + テストID**: `route.test.ts` / G-01〜G-05, P-01〜P-12
- **判定**: MUST
- **指摘内容**: route integration の repo throw / unexpected error path が未検証。AC-5 の異常系観点として Supabase/repo エラーが API 層で 500 など適切に扱われるか確認できない。
- **推奨対応**: `listPreferences.mockRejectedValueOnce(...)`、`updatePreference.mockRejectedValueOnce(...)`、`softDeletePreference.mockRejectedValueOnce(...)` を追加し、レスポンス status とエラー body/log を検証する。

### CXR3T-10
- **対象ファイル + テストID**: `PreferencesContainer.delete.test.tsx` / DL-09
- **判定**: MUST
- **指摘内容**: disabled 検証が `if (stillDialog) { if (btn) { expect(btn.disabled).toBe(true) } }` の条件付きになっており、Dialog やボタンが消えた場合は disabled assert が実行されない。常に通るテストになり得る。
- **推奨対応**: 削除中は Dialog が残る仕様なら `getByRole` で必ず存在を要求する。消える仕様なら disabled 検証ではなく loading state の別要素を明示 assert する。

### CXR3T-11
- **対象ファイル + テストID**: `PreferencesContainer.weight.test.tsx` / W-03, W-04
- **判定**: MUST
- **指摘内容**: PATCH fetch の body / headers / weight 値が検証されていない。`method=PATCH` でどこかへ fetch していれば通るため、更新値が API に正しく渡る保証が弱い。
- **推奨対応**: `fetchMock` の第2引数から `body` を parse し、`{ weight: 5 }` が送信されること、必要な `Content-Type` が設定されることを検証する。

### CXR3T-12
- **対象ファイル + テストID**: `PreferencesContainer.delete.test.tsx` / DL-02, DL-07
- **判定**: MUST
- **指摘内容**: DELETE 成功時に呼ばれた API の URL / method / 対象 ID が十分に検証されていない。UI から消えたことは見ているが、誤った endpoint を叩いても mock が `ok: true` なら通る。
- **推奨対応**: 単体削除では `/api/v1/preferences/pref-001` + `method: "DELETE"`、一括削除では選択した全 ID それぞれに DELETE が呼ばれることを assert する。

### CXR3T-13
- **対象ファイル + テストID**: `PreferencesContainer.weight.test.tsx` / W-05, W-06
- **判定**: NICE
- **指摘内容**: W-06 は W-05 の toast.error 文言確認とほぼ重複している。W-05 ですでに rollback と toast 文言を検証しているため、追加価値が薄い。
- **推奨対応**: W-06 を削除するか、`fetch` reject、JSON parse 失敗、ネットワーク例外など別の異常系に差し替える。

### CXR3T-14
- **対象ファイル + テストID**: `PreferencesContainer.weight.test.tsx` / W-03, W-04
- **判定**: NICE
- **指摘内容**: W-03 は「fetch が呼ばれる」、W-04 は「PATCH endpoint が呼ばれる」で、同じ操作をほぼ重複検証している。
- **推奨対応**: W-04 に統合し、呼び出し有無・method・URL・body をまとめて具体的に検証する。

## 補足

- レビュー実施日: 2026-05-25
- 使用モデル: gpt-5.5 (medium reasoning effort)
- セッション ID: 019e5d55-327e-7be3-afbe-5a187469a96d
- 対象テストファイル数: 8ファイル / 92ケース
- 入力: 実テストコード全文 (72KB) + AC-5 全文 + 3_test.md 計画部分
- トークン使用量: 43,222
