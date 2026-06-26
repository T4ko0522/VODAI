# 2_plan.md Codex 再レビュー (R2)

## 実行環境
- model: gpt-5.5
- reasoning_effort: medium (デフォルト)
- codex-cli: 0.130.0
- 実行日: 2026-05-25
- 前回レビュー: `reviews/2_plan.codex.md`

---

## 総評

前回 BLOCKER 3 件はすべて解消済み。User Gate での承認記録が §0-F / §0-H / §0-J に明確に追記されており、各意思決定が可視化されている。F-B-03 除外の波及は §1 / §2 / §4 / §6 / §7 いずれも整合が取れている。lint 節目化 (Group A/B/C/D + Final full check) は AC-11 充足を保証する構成として成立している。ミュート/ソロ/ロックのセマンティクスも既存の `main-composition.tsx` / `clip-sequence.tsx` 構造と矛盾しない。新規 BLOCKER はなし。

---

## 前回 BLOCKER 解消確認

| # | 前回 BLOCKER | 解消状況 | 根拠 |
|---|---|---|---|
| BLOCKER-1 | §0-F の配置先が AC-5 リテラル違反 | **解消済み** | §0-F に「User Gate 2026-05-25 で承認済み (Codex BLOCKER-1)」と明記。計画内判断からユーザー承認済みの意思決定に昇格した |
| BLOCKER-2 | §0-H の track-history 新設が AC-3 / brief 違反 | **解消済み** | §0-H に「User Gate 2026-05-25 で承認済み (Codex BLOCKER-2)」と明記。brief の「新規抽象化禁止」からの逸脱も最小限の新規ファイル追加として合理化されている |
| BLOCKER-3 | F-B-03 の「UI のみ変更」で描画未反映を明記していない | **解消済み** | §0-J で「duration を変更してもプレビューに反映されない」ことを理由に F-B-03 を本 PR 除外。§7 AC-4 行も「P1 で対応 / 本 PR 未実装」に更新済み |

---

## F-B-03 除外の波及整合確認

- §1: 取り消し線で除外マーク済み
- §2: `timeline-clip.tsx` への transition ハンドル追加 / `use-transition-resize.ts` 新設がマトリクスから削除済み
- §4: 11 コミット (機能 9 + 準備 1 + docs 1) に再編済み、F-B-03 の行なし
- §6: F-B-03 除外による P1 復活コストを低リスクに明記済み
- §7: AC-4 が「P1 で対応」と明記済み
- `0_acceptance.md` 側には AC-4 / 10 機能表記が残るが、計画書内で「AC ファイルは触らず読み替える」と明示しているため BLOCKER にならない

---

## BLOCKER

なし

---

## MUST (新規発見のみ)

### MUST-1: F-A-02 の track-history と既存 undo/redo UI の接続方針が未明記
- **該当箇所**: §1 F-A-02 / §0-H
- **問題**: `track-history.ts` を新設するだけでは、既存の `undo` / `redo` UI キーバインド・ボタンから M/S/L トグルが「戻せる」状態にならない。`useTimelineStateResult` が expose する `undo` / `redo` を track-history の `undo` / `redo` と接続する方針 (例: 複合 history、共有 dispatch、または別途 Track 用ショートカット) が計画に記載されていない。AC-3「Undo / Redo 対象」の充足確認が困難になる。
- **推奨対応**: F-A-02 の実装節または §0-H に「既存 undo/redo ショートカット (Ctrl+Z / Ctrl+Y) が track-history の操作をどう呼び出すか」を 1 行明記する (例: `useTimelineState` が track-history の undo/redo を内部で composit して返す、または別ショートカットで操作する等)。

### MUST-2: F-C-01 の `ClipEffects` 部分指定 (Partial) 対応方針が未明記
- **該当箇所**: §1 F-C-01 / コントラクト
- **問題**: AC-1 は `effects: { brightness: 1.5 }` のような部分指定を要求している。既存型 `ClipEffects` の各フィールドが required の場合、`effectsToFilterString` が `Partial<ClipEffects>` を受け取れるか、または `DEFAULT_CLIP_EFFECTS` にマージして完全オブジェクトを作ってから渡すか、方針が計画に記載されていない。`inspector の { ...prev, brightness: v }` も `prev` が `undefined` のとき (effects が設定されていない clip) にランタイムエラーになる可能性がある。
- **推奨対応**: `effectsToFilterString(effects: ClipEffects | undefined): string | undefined` のコントラクトを `Partial<ClipEffects> | undefined` に変更するか、呼び出し側で `DEFAULT_CLIP_EFFECTS` にマージする方針を明記する。

### MUST-3: F-B-05 の `useCurrentFrame` 呼び出し箇所の記述が矛盾している
- **該当箇所**: §1 F-B-05 / 重要設計判断
- **問題**: 「`ClipSequence` 本体に `useCurrentFrame` を追加」という記述と「`<Sequence>` 内側の inner component で relative frame を取る」という記述が同一節に混在しており、実装者が誤解する可能性がある。Remotion 仕様上、後者 (inner component 内での `useCurrentFrame`) が正しい。
- **推奨対応**: 重要設計判断の記述を「`ClipSequence` 内に `<VideoClipBody>` 等の inner component を切り出し、その内部で `useCurrentFrame()` を呼ぶ」に統一し、「`ClipSequence` 本体に追加」という誤解を招く文言を削除する。

---

## NICE (新規発見のみ)

### NICE-1: F-D-04 の `isCustomized` 判定で partial overlay の正規化が必要
- **該当箇所**: §1 F-D-04 / `isCustomized()` 関数
- **評価**: F-D-04 の MUST-4 (前回) は「保守的設計に寄せる」か「normalize してから比較する」として着地しているが、計画書ではまだ深い比較ロジック (`SIGNATURE_FIELDS.every(f => deepEqual(...))`) が記載されたまま。実装時にプリセット由来の clip でも `undefined` vs `0` の差でカスタマイズ判定になりやすい点は変わっていない。実装前に「プリセット overlay の未指定フィールドをデフォルト値で埋めてから比較する」を一言追記するとよい。

---

## 判定
- BLOCKER: **0 件** / MUST: 3 件 (新規) / NICE: 1 件 (新規)
- **Phase 3 着手可否: GO**

前回 BLOCKER はすべて解消済み。新規 MUST-1〜3 は AC 充足上の懸念であり、実装前または実装中のメモとして補強すれば Phase 3 に支障はない。

---

## 補足
- 実行コマンド: `codex exec --model gpt-5.5 --sandbox read-only --skip-git-repo-check --output-last-message <tmpfile> -`
- プロンプトは stdin (heredoc) で `0_acceptance.md` + `2_plan.md` (User Gate 反映版) を連結して渡した
- 再レビュー観点として「前回 BLOCKER の解消確認」「F-B-03 除外波及」「lint 節目化」「M/S/L セマンティクス」「新規 BLOCKER 判定」を明示的にプロンプトに含めた
- Codex 出力はほぼ同一内容が 3 回繰り返された (streaming の重複と思われる)。上記は 1 回分を整形したもの
