# 3_test.md Opus レビュー

レビュー日: 2026-05-25
対象: M2/P0 9 機能のテスト 12 ファイル / T-001〜T-066 (3_test.md および対応テストコード)

## 総評

純関数層 (clip-effects-css / clip-fade / track-history / analyze-api) は **境界値・順序固定・エッジケースまで丁寧に網羅**されており、レビュー観点 4 (検証性) と観点 1 (網羅性) で高い水準。一方、**「描画パイプライン (Sequence/Composition) への配線」「UI コンポーネント (track header の M/S/L ボタン、aria-label) の動作」「ミュート時の volume=0 と映像描画継続セマンティクス」「panel-transcript / panel-storyboard の loading 状態描画」が unit テスト群でカバーされておらず**、AC-1 / AC-2 / AC-3 / AC-7 / AC-8 のリテラル要件をテストレベルで保証できていない。さらに `bulk-style-confirm.test.tsx` 1 ファイルに **TS2307 を確実に発生させる相対パスミス** が残っており、Phase 5 着手前に修正する必要がある。

- BLOCKER: 0 件
- MUST: 5 件
- NICE: 5 件

## AC 対応マトリクス

| AC | テスト ID | 充足度 | 補足 |
|---|---|---|---|
| AC-1 (F-C-01: effects) | T-004〜T-008 | 部分 | `effectsToFilterString` の純関数テストのみ。`clip-sequence` 描画への配線 (`mediaStyle.filter`) は **未検証**。AC-1 リテラル「GUI から設定するとプレビューに反映される」は unit テストで確認できない |
| AC-2 (F-B-05: fade) | T-009〜T-016 | 部分 | `clampFadeFrames` / `computeFadeOpacity` の純関数のみ。`VideoClipBody` の `hasFade && { opacity }` 配線、秒→フレーム変換 (`Math.round(fadeIn * fps)`) は **未検証** |
| AC-3 (F-A-02: ロック/ソロ/ミュート) | T-017〜T-022 | 部分 | track-history と Solo フィルタは OK だが、(1) M/S/L **ボタン UI のテスト皆無** (aria-label / クリック → handleTrackUpdate)、(2) **ミュート時に映像が描画継続し volume=0 になる**セマンティクスのテスト無し |
| AC-5 (F-D-03: プリセット) | T-023〜T-026 | 充分 | 20 種以上 / kebab-case / ユニーク / 既存 7 件保護で十分 |
| AC-6 (F-D-04: 一括変更) | T-027〜T-031 / T-057〜T-066 | 充分 | hook + isCustomized + Dialog で網羅。NICE 程度の補足あり |
| AC-7 (F-G-01: transcript) | T-032〜T-039 | 部分 | fetch URL / 200/404/500 / クリック → onSeek は OK。**loading 状態 (3 状態固定描画) のテストが欠落** (MUST-5) |
| AC-8 (F-G-03: storyboard) | T-040〜T-047 | 部分 | 主要パスは OK だが loading 状態テスト無し (MUST-5)、empty state の正規表現が緩い (NICE) |
| AC-9 (F-F-04: auto-split) | T-048〜T-056 | ほぼ充分 | 境界一致 (`cut === clip.start`) と「idx=0 が元 ID を保持する」契約のテストが無い (NICE) |
| AC-10 (F-I-01: 4K) | T-001〜T-003 | 充分 | fetch body + jobId 後始末まで OK |
| AC-11 (横断品質: lint/build) | — | 部分 | テスト計画では言及あり、ただし `bulk-style-confirm.test.tsx` の TS2307 が build を割る可能性 (MUST-1) |
| AC-12 (ドキュメント) | — | — | テスト計画では対象外 |

---

## 指摘

### [MUST-1] `bulk-style-confirm.test.tsx:17` — `import type { TextOverlayStyle } from "../../../types"` のパス階層が誤り

- 該当行: `frontend/src/features/editor/domains/panels/components/__tests__/bulk-style-confirm.test.tsx:17`
- 階層: `__tests__` → `components` → `panels` → `domains` → `editor` なので `types.ts` までは **4 階層 (`../../../../types`)** 必要。`../../../types` は `panels/types.ts` を指すが、そのファイルは存在しない (実機で `Test-Path` 確認済み)。
- `import type` なので Vitest (esbuild 系の type-stripping) では実行時エラーにならず Green になるが、`pnpm --dir frontend build` (tsc 経由) では **TS2307 を確実に発生**させる。
- 3_test.md §補足 (lint) と既知の注意点で言及済みだが、**Phase 5 持ち越しではなく Phase 3R で修正すべき**: テスト緑化と AC-11 (build) は別物。
- 修正案: `import type { TextOverlayStyle } from "../../../../types";`

### [MUST-2] AC-3 「トラックヘッダーの M / S / L ボタン (aria-label 必須)」のテストが完全欠落

- 3_test.md は T-017〜T-022 で track-history と Solo フィルタを扱うが、**実際にユーザーが操作する `timeline.tsx:552` の Solo ボタン (aria-label `${track.name} ソロ切替`)** のレンダリング / クリック → `handleTrackUpdate` 起動を検証するテストが 1 件も無い。
- 2_plan §1 F-A-02 のテスト計画 1 (`track-header.test.tsx: M/S/L クリック → handleTrackUpdate が呼ばれる`) が **未実装**。
- 影響: aria-label が誤っていても / クリックが配線ミスでも CI 通過。AC-3 リテラル「(aria-label 必須)」を満たすか確認できない。
- 推奨: `timeline.tsx` の Track 行をフォーカスした最小 component test を追加する。最低でも以下:
  - Solo ボタン (aria-label) が描画される
  - クリックで `onTrackUpdate(track.id, { isSolo: !current })` が呼ばれる
  - Mute / Lock ボタンも同様

### [MUST-3] AC-3 ミュートセマンティクス (`isMuted` → volume=0 / 映像描画継続) の動作テストが欠落

- 2_plan §1 F-A-02 で確定したセマンティクス (User Gate / Codex MUST-6): **ミュート = 音声のみ非出力。映像は描画継続**。
- 実装 (`clip-sequence.tsx:209`): `const volume = track.isMuted ? 0 : (clip.volume ?? 1);` — 配線済み。
- しかし、`clip-sequence.test.tsx` の既存テストには `track: makeTrack()` (isMuted 未指定) しか無く、`isMuted=true` 時に `OffthreadVideo`/`Audio` の volume が 0 になり、かつ要素自体は描画される (映像継続) ことを確認するテストが **無い**。
- 影響: 将来「ミュート → 描画スキップ」と誤実装されても回帰検知不可能。
- 推奨: `clip-sequence.test.tsx` または `main-composition` 配下に `track.isMuted = true` ケースを 1〜2 件追加 (volume 属性が "0" / OffthreadVideo は依然描画される、を assertion)。

### [MUST-4] AC-1 / AC-2: `clip-sequence` 配線テスト (mediaStyle.filter / opacity) の欠落

- 2_plan §1 F-C-01 テスト計画 2 (「`effects: { brightness: 10, ... }` → `mediaStyle.filter` が文字列に含まれる」) および F-B-05 テスト計画 2 (`fadeIn: 1, fadeOut: 1, duration: 5` の clip → 描画される + 秒→フレーム変換確認) が **実装されていない**。
- 現状: `effectsToFilterString` / `computeFadeOpacity` の純関数は完璧にテスト済みだが、それらが (1) clip-sequence で正しく呼ばれ、(2) `mediaStyle.filter` / `wrapping style.opacity` に **実際にセットされる**配線は unit テストで無検証。
- 影響: `clip-effects-css.ts` を edit せず `clip-sequence.tsx:200` の `const filterString = effectsToFilterString(clip.effects);` をうっかり消しても全テスト Green。AC-1「プレビューに反映される」を unit レベルで保証できない。
- 推奨: 既存 `clip-sequence.test.tsx` に下記 3 ケースを追加 (Remotion モックは流用可):
  - `clip.effects = { brightness: 50 }` → `offthread-video` 要素の `style.filter` が `"brightness(1.5)"` を含む
  - `clip.fadeIn = 1, clip.fadeOut = 1, duration = 5, fps=30` で `frame=0` モック → 親 `AbsoluteFill` の `style.opacity` が `0` 付近
  - 秒→フレーム変換 (`Math.round(fadeIn * fps)`) 後の clamp が呼ばれていること (副次的)

### [MUST-5] AC-7 / AC-8: loading 状態の固定描画テストが欠落

- AC-7 リテラル: 「loading / error / success の **3 状態で固定描画**する」と明示。AC-8 も類似要件。
- 現状 `panel-transcript.test.tsx` / `panel-storyboard.test.tsx` には:
  - 初期状態 (idle) ✓ (T-035 / T-043)
  - success ✓ (T-036 / T-044)
  - error ✓ (T-038・T-039 / T-047)
- しかし **loading 状態 (fetch 進行中 / promise 未解決)** のテストが両ファイルに **無い**。「3 状態」要件のうち 1 状態が未検証。
- 影響: 実装が loading 中に何も描画しなくても、または error と区別できない描画になっていても CI 通過。AC-7 / AC-8 のリテラルを満たすか確認できない。
- 推奨: 両 panel に最小 1 ケース追加:
  ```ts
  it("読み込み中は loading 状態が表示される", () => {
    mockGetAnalyzeTranscript.mockReturnValueOnce(new Promise(() => {})); // never resolves
    render(<PanelTranscript onSeek={vi.fn()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-loading" } });
    fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));
    // loading インジケータ (Spinner / role="status" / 「読み込み中」等) が描画される
    expect(screen.getByRole("status") ?? screen.getByText(/読み込み中|Loading/i)).toBeDefined();
  });
  ```

---

### [NICE-1] `main-composition.solo.test.tsx` の interpolate モックが線形補間しない

- L37-43 で `interpolate` を「両端だけ正しく、中間は output[0] を返す」モックにしている。Solo フィルタ自体は `useCurrentFrame()` を経由しないため Solo テスト目的としては問題ないが、**もし将来「fade を伴った Solo クリップ描画」を同ファイルで足すと、線形補間が機能していないことを見落とす可能性**。
- 推奨: モックを `(f, [i0,i1], [o0,o1]) => o0 + (o1-o0) * Math.max(0, Math.min(1, (f-i0)/(i1-i0)))` 程度に改善するか、その制限を `/* note: interpolate mocked for boundary only */` でコメント明記。

### [NICE-2] `panel-storyboard.test.tsx` の empty state 検証が緩い

- T-046: `screen.queryByText(/シーン.*検出|no scene|empty/i)` で `not.toBeNull` を assert。文言契約 (例: `"シーンが検出されませんでした"`) を固定していないため、`"e"` 1 文字でもパスする。
- 推奨: 文言を `3_test.md` に固定するか、`screen.getByText(/シーンが検出されません/i)` 等のより厳しいマッチで明示する。

### [NICE-3] `use-timeline-state-auto-split.test.ts` 境界一致 / idx=0 の元 ID 保持テストが無い

- 実装 `use-timeline-state.ts:490`: `validCuts = ... .filter(t => t > clip.start && t < clipEndSec)` — 境界一致は **除外**。
- 実装 `:510`: `idx === 0 ? clip.id : ...` — 元 clip の ID を保持する明示契約あり。
- いずれも 3_test.md / テスト本体で**仕様として固定されていない**。リファクタ時に挙動が変わっても気付けない。
- 推奨: 「`cut_points_ms=[0]` で clip.start=0 → no-op (境界一致は除外)」「`cut_points_ms=[5000]` → 2 分割後 1 件目の id が元の clip.id を保持」を追加。

### [NICE-4] `panel-transcript.test.tsx` の `404` エラー文言検証が `/transcript|未生成|分析/i` で広すぎる

- ファイル中の他テキスト (jobId フォーム / 読み込みボタンのラベル) と被ると偽陽性になりうる。例えば `/分析/` は jobId 入力ヒントテキストに含まれる可能性。
- 推奨: エラー状態の存在を `data-testid="transcript-error"` の存在で確認する形に変える、または `role="alert"` 要素を厳密 query する。

### [NICE-5] `text-presets.test.ts` kebab-case 正規表現が ASCII 末尾でハイフン許可の境界を扱えない

- `/^[a-z]+(-[a-z0-9]+)*$/` は `tiktok-bold-yellow` を許容しつつ `tiktok-bold-` (末尾ハイフン) を弾く点で正しい。ただし `tiktok-1bold` のように数字始まりのセグメントが許容されない (`[a-z0-9]+` なので OK)、`shorts-` (末尾) は弾く (OK)、`shorts--clean` (二重ハイフン) は弾く (OK)。問題は無いが、`id` が予約語と衝突しないか (例: `default`, `new`) のチェックが無い。NICE 程度。

---

## 判定

- BLOCKER **0 件** / MUST **5 件** / NICE **5 件**
- **Phase 5 着手は条件付きで可**: 純関数層の網羅は十分なため、機能の正しさは保証できている。ただし MUST-1〜MUST-5 は **AC-1 / AC-2 / AC-3 / AC-7 / AC-8 / AC-11 を unit レベルで保証していない**点で **Phase 5 持ち越し前に対応すべき**。
  - MUST-1 (TS2307 パス誤り) は 1 行修正で済むため Phase 3R 中に at-tester に即対応依頼を推奨。
  - MUST-2〜MUST-5 は既存 `clip-sequence.test.tsx` / `timeline.tsx` 周辺 / panel-transcript / panel-storyboard に最小ケース追加で対応可能 (推定 150〜200 行)。
- NICE は Phase 5 以降で順次対応可。
