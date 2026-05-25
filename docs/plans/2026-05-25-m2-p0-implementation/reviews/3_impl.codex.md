# Impl Review (Codex)

## 要旨

- BLOCKER: 2 / MUST: 6 / NICE: 3

### BLOCKER 一覧

| # | ID | 概要 |
|---|---|---|
| B-1 | AC-10 schema | `schema.ts` の `z.enum` / `RESOLUTION_MAP` に `"4k"` が未追加のため 4K エクスポートが API 層で 400 になる |
| B-2 | AC-11 tsc | `bulk-style-confirm.test.tsx:17` の import パスが誤っており型チェックが失敗 (MUST↑BLOCKER by reviewer — AC-11 の `pnpm build` 通過要件に準拠) |

---

## Codex 所見 (第 2 回 — §0 読み替えルール適用後)

### 実行パラメータ

- コマンド: `codex exec --model gpt-5.5 -c model_reasoning_effort="medium" --sandbox read-only --skip-git-repo-check --output-last-message <file> -`
- プロンプト: `2_plan.md §0` + `3_impl.md` + `git diff --stat abb1731..HEAD` + 既知問題整理
- 実行日: 2026-05-25

### BLOCKER

**B-1: AC-10 — 4K export が API schema で 400 拒否**

`frontend/src/app/api/v1/export/schema.ts:9` が `z.enum(["720p", "1080p"])` のまま、同 `:20` の `RESOLUTION_MAP` にも `"4k"` が存在しない。UI/store/constants は 4K 対応済みだが、`/api/v1/export/render` へ `"4k"` を送ると 400 になる。AC-10 の受入条件「4K + H.265 の組み合わせで `render_jobs` API へ正しく投げられることを確認する」が未充足。

改修案 (Codex):
```ts
// schema.ts
resolution: z.enum(["720p", "1080p", "4k"]),
// ...
RESOLUTION_MAP = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
}
```

**B-2: AC-11 — tsc エラー (テスト import パス誤り) [Codex: MUST → BLOCKER に格上げ]**

`frontend/src/features/editor/domains/panels/components/__tests__/bulk-style-confirm.test.tsx:17` の `../../../types` は階層が不足しており `tsc --noEmit` が失敗する。正しくは `../../../../types`。AC-11 の受入条件に `pnpm --dir frontend build` が含まれており、ビルド時の型エラーとして顕在化する。

3_impl.md では「ロール境界上テストファイルを変更できない」と説明されているが、型チェック通過は AC-11 の受入条件であり回避できない。

### MUST

**M-1: codegen-sync — F-C-01/F-B-05/F-A-02 がエクスポート artifact に反映されない**

`use-timeline-to-code-sync.ts` が `generateClipFile` 等を workspace 向けに書き出しているが、`timeline-data-codegen.ts` の per-clip props は `speed/scale/volume/freezeAt` のみで `effects` / `fadeIn` / `fadeOut` が含まれていない。また `Track.isSolo` / `isMuted` も export artifact に反映されない。

ライブプレビュー (`clip-sequence.tsx`) は Zustand state を直接参照するため正常に動作する。エクスポート時は workspace artifact (Monaco バンドル済みコード) が Remotion で Render されるため、これらのプロパティが `undefined` になる。

AC-1 / AC-2 / AC-3 の受入条件はいずれも「プレビューに反映される」スコープのため、現 PR の AC 充足上は MUST 扱いとする (エクスポート後の品質問題として BLOCKER 相当だが受入条件外)。

改修案 (Codex):
```ts
// timeline-data-codegen.ts の per-clip props 生成部分に追加
effects: clip.effects ?? undefined,
fadeIn: clip.fadeIn ?? undefined,
fadeOut: clip.fadeOut ?? undefined,
```
およびトラックの `isMuted`/`isSolo` を `generateCompositionFile` または track props に反映する必要がある。

**M-2: Track Undo/Redo が時系列 Undo にならない + ツールバー無効化バグ**

`use-timeline-state.ts:290` は clip history が空の時だけ track history を undo する実装のため、clip 編集 → track mute の順に操作して Undo すると「最後の track 操作」ではなく「clip 操作」が戻る。

追加問題: `editor.tsx:728` は toolbar に `history.length` (clip 履歴のみ) を渡すため、M/S/L だけを変更した直後は `historyCount === 0` で Undo ボタンが disabled になる。

**M-3: Lock の効き方が不完全**

timeline drag は `timeline-clip.tsx` / `use-timeline-drag.ts` でトラック lock を確認しているが、Inspector は `inspector-panel.tsx:879` で `clip.isLocked` のみチェックする。locked track 上のクリップを Inspector から編集・削除できてしまう。また `handleDeleteClip` / ripple delete も lock チェックなしで削除する。

**M-4: 自動シーン分割で短セグメントがある場合に元 clip が失われる可能性**

`use-timeline-state.ts:497` で先に original clip を除去し、`:505` で短い segment を `continue` するため、cut が開始直後や密集している場合に元 clip の先頭/末尾が失われる可能性がある。既存 `splitClip` が持つ `< 0.1秒` no-op ガードと同等の前処理が `handleAutoSplitFromShots` にない。

**M-5: 自動分割の未選択 no-op — ユーザーに失敗理由が伝わらない**

`editor.tsx:606` が `selectedClipIds[0] ?? ""` を渡し、hook 側はクリップ不在で return するだけ。「全シーンで分割」ボタンを押しても何も起きず、クリップ選択が必要であることがユーザーに伝わらない。disabled 制御またはエラートースト等が必要。

**M-6: Storyboard サムネイルが既存 `media-thumbnail.tsx` を再利用していない**

`panel-storyboard.tsx` のシーングリッドは番号プレースホルダーのみで、AC-8 の「既存 `media-thumbnail.tsx` 等の thumbnail コンポーネントを再利用する」に反する。3_impl.md ではフレーム抽出を P1 とした旨が記載されているが、AC-8 は再利用を必須としている。

### NICE

**N-1: `effectsToFilterString` が blur 以外の値を clamp しない**

`clip-effects-css.ts` は `blur` だけ `Math.max(0, v)` で下限補正しているが、他の効果 (`brightness < -100` 等) は clamp なし。LLM 経由や保存データから範囲外の値が入ると無効な CSS になる可能性がある。

**N-2: Transcript / Storyboard の fetch 競合応答対策なし**

複数の jobId を連続ロードした場合、古いリクエストが後から resolve して新しい結果を上書きできる。`AbortController` や request ID による競合排除があるとテストしやすくなる。

**N-3: `isCustomized` の `JSON.stringify` 比較がプロパティ順依存**

`bulk-style-confirm.tsx` の `deepEqual` は `JSON.stringify` を使っているためプロパティ順が異なると同一オブジェクトでも customized 扱いになる。実用上は大きな問題ではないが、codec/import 経由のデータで確認ダイアログが過剰表示される可能性がある。

---

## §0 読み替えにより除外した項目 (第 1 回 Codex での false-positive)

| 第 1 回指摘 | 除外理由 |
|---|---|
| AC-4 未実装 (transition drag) | §0-J: F-B-03 を本 PR から除外 (User Gate 2026-05-25 確定) |
| AC-2 単位不一致 (ms vs 秒) | §0-G: 秒単位が正しい実装。AC-2 のミリ秒記述は誤り |
| AC-9 splitClip 未使用 | §0-D: `handleAutoSplitFromShots` 内部実装は User Gate 承認済み |
| AC-8 スキーマ不一致 | §0-C: `{ timestamp_ms, confidence }[]` は AC 誤記。実装スキーマが正 |
| track-history.ts 新設 | §0-H: `commitTimelineChange` の Track 非対応を解決する最小実装として User Gate 承認済み |
| text-presets.ts 配置 | §0-F: `domains/panels/components/` への配置は User Gate 承認済み |

---

## 補足

- コマンド: `codex exec --model gpt-5.5 -c model_reasoning_effort="medium" --sandbox read-only`
- 第 1 回実行 (§0 なし): BLOCKER 4 件のうち 3 件は §0 読み替えによる false-positive だった
- 第 2 回実行 (§0 付き): 真の BLOCKER 2 件 / MUST 6 件 / NICE 3 件
- B-2 (tsc error) は Codex 第 2 回で MUST 判定だったが、AC-11 の `pnpm build` 通過要件に照らし BLOCKER に格上げした
- M-1 (codegen-sync) は Codex 第 2 回では BLOCKER 判定だったが、AC-1/AC-2/AC-3 の受入条件が「プレビュー」スコープであるため MUST に格下げした
- M-6 (サムネイル再利用) は第 1 回 Codex の MUST にあり、AC-8 と照合して MUST 確定
