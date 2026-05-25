# 2_plan.md Codex レビュー

## 実行環境
- model: gpt-5.5
- reasoning_effort: medium (デフォルト)
- codex-cli: 0.130.0
- 実行日: 2026-05-25

---

## 総評

計画全体の粒度・構成は高水準で、TDD サイクル、frontend 閉じ、共有 fetcher 先行コミット、機能単位 1 コミットの方針は成立している。ただし §0 の読み替え判断のうち **AC-5 配置先 (§0-F)・AC-3 track-history (§0-H)・AC-9 auto split (§0-D)・AC-8 confidence 非表示 (§0-C)・AC-2 秒単位 (§0-G)** は受入条件の字面から逸脱しており、実装着手前の User Gate で明示承認を得る必要がある。特に AC-5 と AC-3 は承認なしの状態だと Phase 3R レビューで BLOCKER 扱いになり得る。

---

## BLOCKER

### BLOCKER-1: §0-F の配置先が AC-5 リテラル違反
- **該当箇所**: §0-F / AC-5
- **問題**: AC-5 は「`frontend/src/features/editor/domains/text/` 配下に配置」と明記しているが、計画は `0_brief.md` の「新規ディレクトリ禁止」を優先して `domains/panels/components/text-presets.ts` に配置する。これは計画内判断だけで吸収できる差分ではない。
- **影響**: Phase 3R レビューで AC 充足の観点から BLOCKER 指摘が発生する。
- **推奨対応**: User Gate で「AC-5 の `domains/text/` 指定を放棄し `domains/panels/components/text-presets.ts` に置く」ことを明示承認する。承認が得られない場合は `domains/text/` ディレクトリを作成すべき。

### BLOCKER-2: §0-H の track-history 新設が AC-3 リテラル違反 + brief 方針違反
- **該当箇所**: §0-H / AC-3 / 0_brief.md 実装方針
- **問題**: AC-3 は「`commitTimelineChange` に通す」と明記しているが、計画は独立した `track-history.ts` を新設する。さらに `0_brief.md` は「新規抽象化を導入しない」と定めており、専用 history の追加はその両方に擦り傷をつける。
- **影響**: AC の字面を満たさないため受入確認で失敗する可能性が高い。
- **推奨対応**: User Gate で「track-history.ts 新設により AC-3 の `commitTimelineChange` 指定を逸脱する」ことを承認する。代替案として `commitTimelineChange` を clips 専用から project/timeline snapshot 汎用に拡張する案があるが影響範囲が大きい。

### BLOCKER-3: F-B-03 の「UI のみ変更」方針と AC-4 の有用性問題
- **該当箇所**: §1 F-B-03 / §9 補足 / AC-4
- **問題**: AC-4 は「ハンドル操作 → state 変更」を求めているが、§9 補足で「GUI 編集は描画に反映されない (P1 以降)」とある。`TimelineClip.transition.duration` が更新されてもプレビューの transition 効果が変わらないため、レビュー時に「編集できるが意味がない機能」と見なされる可能性がある。
- **影響**: AC-4 の文面上は state 更新のみで可だが、実際に機能が動作しているように見えない状態で PR を出すと UX 品質 BLOCKER になり得る。
- **推奨対応**: PR description と受入確認手順に「duration 値の編集 UI であり、視覚的 transition 反映は P1 (F-B-01 の `<TransitionSeries>` 採用後)」と明記する。

---

## MUST

### MUST-1: §0-C の shots.json スキーマ読み替えを User Gate で承認
- **該当箇所**: §0-C / AC-8
- **問題**: AC-8 は `{ timestamp_ms, confidence }[]` を明記しているが、worker 実スキーマは `{ shots, cut_points_ms }` 形式で `confidence` は出力されない。計画は合理的な読み替えを行っているが、AC に明記された `confidence` を実装しないため受入時に問題になる可能性がある。
- **推奨対応**: User Gate で「AC-8 の `{ timestamp_ms, confidence }[]` は誤記であり worker 実スキーマに従う。confidence は本 PR スコープ外」として承認を得る。計画書の説明は十分だが承認記録が必要。

### MUST-2: §0-G の fadeIn/fadeOut 単位 (秒) を PR description と型コメントで明示
- **該当箇所**: §0-G / AC-2
- **問題**: AC-2 は「ミリ秒」と明記しているが既存型コメント・描画コードは秒前提。秒として実装する判断自体は妥当だが、テスト名・PR description・型コメントで「秒単位」を明示しないと将来の混乱が残る。
- **推奨対応**: 型コメント (`// Duration in seconds`) と UI ラベルに単位を明記する。PR description で「AC-2 のミリ秒記述は誤りであり既存実装 (秒) に準拠する」と記載する。

### MUST-3: §0-B の `opacity` → `grayscale` 置換前に全 repo grep が必要
- **該当箇所**: §0-B / F-C-01
- **問題**: 「実利用がテストファイル 1 件のみ」という調査は `frontend/` 内のコードのみを対象にしている可能性がある。LLM プロンプト・zod schema・JSON サンプルデータ・codegen スクリプトが `effects.opacity` を参照している場合、型変更後に実行時エラーが発生する。
- **推奨対応**: 実装前に `grep -r "effects\.opacity\|\"opacity\"" --include="*.ts" --include="*.tsx" --include="*.json" --include="*.py" .` を全 repo で実行し、結果を実装コミットのコメントに記録する。

### MUST-4: F-D-04 の deep-equal 判定でのカスタマイズ誤検知リスク
- **該当箇所**: §1 F-D-04 / `isCustomized()` 関数設計
- **問題**: プリセット overlay は `Partial<TextOverlayStyle>` だが、実 clip の `textOverlay` は default 値が展開済みの可能性がある。`SIGNATURE_FIELDS` で `overlay[f]` と `p.overlay[f]` を深い比較すると、プリセット由来の clip でも `undefined` vs 展開済みデフォルト値の差でカスタマイズと誤判定しやすい。
- **推奨対応**: 比較前に `overlay[f] ?? defaultValue` で normalize するか、「プリセット ID を clip に保存していない以上は常に確認ダイアログを表示する (保守的設計)」に変更する。

### MUST-5: §0-D の `handleAutoSplitFromShots` は AC-9「呼び出すだけ」と乖離
- **該当箇所**: §0-D / AC-9
- **問題**: AC-9 は「既存 `splitClip` 関数を変更しない (呼び出すだけ)」と記述している。計画は `splitClip` の算術を複製した新関数を作るため、「呼び出すだけ」の字面とは異なる実装になる。
- **推奨対応**: User Gate で「single undo を優先するため `splitClip` の算術を内部参照した新規 bulk split 関数を作る。既存 `splitClip` は変更・削除しない」として承認を得る。

### MUST-6: F-A-02 のミュート動作仕様が未確定
- **該当箇所**: §1 F-A-02 / AC-3
- **問題**: 計画では Solo フィルタは `main-composition.tsx` に実装されるが、Mute の実装が「volume=0」か「描画スキップ」か不明確。video track の mute が「音声のみ」なのか「映像も非表示」なのかは機能上重要な差異である。Remotion の `OffthreadVideo` component では volume prop と visibility は独立している。
- **推奨対応**: 実装前に「mute = 音声 volume=0、映像は引き続き表示」として仕様を固定し、計画書または実装コメントに記載する。

### MUST-7: F-G-01 / F-G-03 の jobId 手入力 UI で受入確認が困難
- **該当箇所**: §0-E / AC-7 / AC-8
- **問題**: P0 内では jobId 共有ストアを作らない方針 (新規抽象化禁止) は理解できるが、実際の受入確認でテスターが有効な jobId を取得する手段が不明確。既存の `panel-analysis.tsx` から jobId をコピーできる動線が計画に記載されていない。
- **推奨対応**: PR description の動作確認手順に「①analysis パネルで解析を実行 → ②完了した jobId をコピー → ③transcript/storyboard パネルに入力」のフローを明記する。

### MUST-8: 機能コミットごとの full lint 実行は完走リスクが高い
- **該当箇所**: §5 lint/type-check 方針
- **問題**: 各コミット直前の `pnpm --dir frontend lint` は ESLint の全ファイルスキャンを含むため、10 機能 × 毎回実行は時間的制約の中で完走を妨げるリスクがある。
- **推奨対応**: 機能コミットごとは「対象テストファイルの Vitest 通過」、4〜5 機能ごとに `lint`、全機能完了後に `build` というサイクルに変更する。AC-11 は最終コミット時点で満たせばよい。

---

## NICE

### NICE-1: analyze-api.ts 先行コミットは適切
- **該当箇所**: §3-A
- **評価**: F-G-01 / F-G-03 / F-F-04 を正しくアンブロックする。型定義もここで固められるため後続パネル実装が安定する。

### NICE-2: F-B-05 の inner component 化は Remotion 仕様上正しい
- **該当箇所**: §1 F-B-05
- **評価**: `useCurrentFrame()` を `<Sequence>` 内の relative frame として扱う分割設計は適切。テストで frame=0 / middle / end の style.opacity を検証するとより強固になる。

### NICE-3: F-D-03 の schema parse テストは良いが事前確認が必要
- **該当箇所**: §1 F-D-03 テスト計画
- **評価**: `textOverlayStyleSchema.partial()` が存在しない場合に備え、実装前に schema ファイル (`schemas.ts`) の構造を確認する手順を計画に追記するとよい。

### NICE-4: F-G-03 の `media-thumbnail.tsx` パス確認を早い段階で行う
- **該当箇所**: §6 高リスク / §1 F-G-03
- **評価**: リスクとして記載されているが、確認タイミングを「F-G-03 の直前」ではなく「analyze-api.ts 先行コミット後」に早めることで、F-G-03 のコミット遅延を防げる。

### NICE-5: `5_final.md` 作成がコミット計画に明示されていない
- **該当箇所**: §4 コミット計画 / AC-12 / Definition of Done
- **評価**: docs コミット (#12) に `5_final.md` 作成と PR description 作成を含めるか、別途コミットとして明記するとよい。

---

## 判定
- BLOCKER: 3 件 / MUST: 8 件 / NICE: 5 件
- **Phase 3 着手の可否**: BLOCKER-1 (AC-5 配置先) と BLOCKER-2 (AC-3 track-history) は User Gate での承認取得を前提とすれば着手可能。BLOCKER-3 は PR description 明記で対処可能。MUST-1〜MUST-8 は実装中の留意事項として対処可能。

---

## 補足
- 実行コマンド: `codex exec --model gpt-5.5 --sandbox read-only --skip-git-repo-check --output-last-message <tmpfile> -`
- プロンプトは stdin (heredoc) で 4 ファイル (0_brief.md / 0_acceptance.md / 1_explore.md / 2_plan.md) を連結して渡した
- Codex 出力はほぼ同一内容が 3 回繰り返された (streaming の重複と思われる)。上記は 1 回分を整形したもの
