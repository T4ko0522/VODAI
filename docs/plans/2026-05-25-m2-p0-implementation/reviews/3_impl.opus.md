# 3_impl.md Opus レビュー

## 総評

9 機能 + 準備の計 10 コミットで 2_plan.md の §0 解釈 (置換 §0-B / 秒単位 §0-G / track-history §0-H / handleAutoSplitFromShots §0-D / 配置先 §0-F) はおおむね忠実に反映され、Vitest 735 ケース全 pass、ESLint 0 error は確かな仕上がり。`VideoClipBody` 切り出し / `clip-effects-css.ts` / `clip-fade.ts` / `track-history.ts` の分離方針も妥当で、関心の分離と純粋関数化は計画通り達成されている。

一方で **F-F-04 (自動シーン分割) は worker の出力スキーマ解釈を誤っており、`clip.start` または `clip.offset` が 0 でない典型ケースで分割位置が破綻する**。テスト (`use-timeline-state-auto-split.test.ts`) はすべて `start=0, offset=0` のクリップでしか書かれていないため Green になっているが、AC-9 「対象クリップに対して各シーン境界で分割」を満たさない。

加えて **F-D-04 の `handleBulkUpdateClips` が `textOverlay` を shallow 置換**しており、bulk 適用すると **ユーザーが書いた字幕本文 (`text`) と座標 (`position`) がプリセット側のデフォルトに上書きされる**。AC-6 のリテラル ("スタイルを一括適用") に反する挙動。

これら 2 件を BLOCKER として戻す必要がある。それ以外は MUST 3 件 / NICE 4 件で、概して品質は高い。

## BLOCKER

### BLOCKER-1: `handleAutoSplitFromShots` が worker の `cut_points_ms` を誤解釈 (タイムライン秒として扱う)

- 該当箇所: `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:488-491`
- 該当箇所 (参照元): `worker/src/video/scenes.py:50` `start_ms = int(start.get_seconds() * 1000)` — メディアファイル先頭からの秒
- 問題:
  - worker の `cut_points_ms` は **メディアファイル内の相対秒 (媒体内の絶対時刻)** であり、タイムライン上の絶対秒ではない。
  - 実装は `cutPointsMs.map(ms => ms / 1000).filter(t => t > clip.start && t < clipEndSec)` でフィルタしており、**メディア秒をタイムライン秒として直接比較**している。
  - `clip.start != 0` または `clip.offset != 0` (= タイムラインの途中に配置、または冒頭をトリム) のクリップでは、cut 点が clip 範囲外と判定されてすべてスキップされる / もしくは想定とまったく違う場所で分割される。
  - 既存テスト `use-timeline-state-auto-split.test.ts` のすべてのケースが `clip.start=0, clip.offset=0` でしか書かれていないため、テストは Green でも実利用ケースで破綻する。
- 影響: AC-9 「対象クリップに対して各シーン境界で `splitClip` を実行する」を満たさない。典型的なユースケース (途中配置クリップ / トリム済みクリップ) で分割位置が出ない。
- 推奨対応:
  - メディア秒 `t` を「タイムライン上の絶対秒」へ変換する。具体的には:
    ```ts
    const mediaEndSec = clip.offset + clip.duration;
    const validCuts = cutPointsMs
      .map(ms => ms / 1000)
      .filter(t => t > clip.offset && t < mediaEndSec) // ← メディア内の有効範囲で絞る
      .map(t => clip.start + (t - clip.offset))         // ← タイムライン秒へ変換
      .sort((a, b) => a - b);
    ```
  - テストに「`clip.start=5, clip.offset=2, duration=10` の途中配置 + トリム済みクリップに `cut_points_ms=[3000, 5000, 8000]` を渡したとき、`segDuration` がそれぞれ 1, 2, 3 になる」相当のケースを追加する。
  - 2_plan.md §0-C には「絶対時刻 ms → 秒変換」とあるが、これが worker の出力仕様 (メディア相対) と整合していない (計画書の文言自体が曖昧)。Phase 5 で計画書の表現も合わせて改める。

### BLOCKER-2: 一括スタイル適用で `textOverlay.text` / `position` などのクリップ固有情報が破壊される

- 該当箇所:
  - 適用側: `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx:856` `onBulkUpdateClips(selectedTextClips.map(c => c.id), { textOverlay: preset.overlay as TextOverlayStyle });`
  - merge 側: `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:474-476` `prev.map(c => (clipIds.includes(c.id) ? { ...c, ...changes } : c))`
- 問題:
  - `handleBulkUpdateClips` の merge は `TimelineClip` のトップレベルで shallow merge。`textOverlay` 全体が `preset.overlay` (`Partial<TextOverlayStyle>` を `as TextOverlayStyle` キャスト) で **置換**される。
  - 結果として **既存クリップの `text` / `position` / `rotation` / `animation` 等もプリセット値で上書き**される。
  - 2_plan.md §1 F-D-04 の「比較対象外 (text / position / animation)」は「カスタマイズ判定の対象外」を意味するもので、**適用時に温存すべき**ものという読み方が AC-6 (「字幕クリップ複数に対し、1 操作でスタイルを一括適用」) の自然な解釈。
  - 実害例: ユーザーが「字幕 A」「字幕 B」「字幕 C」と内容を書いた 3 クリップに `title` プリセットを一括適用 → 全 3 クリップの本文が "タイトル" になり、配置位置も `(50, 50)` に集約される。
  - 加えて `preset.overlay` は zod スキーマ的に `Partial` (例: `title` プリセットは `backgroundColor`/`backgroundOpacity` を持たない) なので、置換後の `textOverlay` は必須フィールドを欠く非正規 state になる。現状は描画側の `overlay.backgroundOpacity > 0` ガードでクラッシュ回避できているが、将来追加するプリセットで `position` を欠くと `clip-sequence.tsx:90` `overlay.position.x` で undefined アクセスして即クラッシュする (将来の落とし穴)。
- 影響: AC-6 機能要件を表面的には満たすが UX 上は壊れている。ユーザーの編集成果物 (字幕本文) を意図せず破壊する。
- 推奨対応:
  - `handleBulkUpdateClips` の特殊ルートとして「`textOverlay` だけはネスト merge」する。または inspector 側で「`text` / `position` / `rotation` / `animation` は既存値を残し、SIGNATURE_FIELDS 相当のスタイルフィールドだけ preset から取り込む」差分を構築して渡す:
    ```ts
    onBulkUpdateClips(
      selectedTextClips.map(c => c.id),
      // 各 clip ごとの textOverlay を構築する必要があるため、ハンドラ側を
      // (clipIds, perClipChanges: Record<id, Partial<TimelineClip>>) などへ拡張するか、
      // inspector 側で個別 onUpdateClip を bulk loop (ただし single undo は handleBulkUpdateClips に集約)
    );
    ```
  - 最小修正としては、`inspector-panel.tsx` 側で「現在選択中の各 clip ごとに `{ ...c.textOverlay, ...preset.overlay }` を作って渡す」必要があるが、現状の API シグネチャ (一律 `changes`) ではこれが表現できない。`handleBulkUpdateClips` を 2 引数 → 「per-clip changes 関数」に変える、もしくは `handleBulkApplyTextStyle(clipIds, presetOverlay)` を専用ハンドラとして追加する。
  - テストにも「`clip.textOverlay.text` が保持されたまま `fontSize`/`color` だけ変わる」ケースを足す。

## MUST

### MUST-1: 自動分割ボタンが「選択クリップなし」で押されたときにサイレント失敗

- 該当箇所: `frontend/src/features/editor/domains/layout/components/editor.tsx:605-609`
- 問題:
  - `onAutoSplit={cutPointsMs => timeline.handleAutoSplitFromShots(selectedClipIds[0] ?? "", cutPointsMs)}` で、選択クリップがないと空文字を渡している。
  - `handleAutoSplitFromShots` 内 `timelineClips.find(c => c.id === "")` は undefined → early return でサイレントに何も起きない。
  - ユーザーは「全シーンで分割」ボタンを押したのに反応がなく、原因がわからない。
- 影響: AC-9 受入手順 (「全シーンで分割ボタンが動作する」) でのつまずきが必発。UX 上の欠陥。
- 推奨対応:
  - `selectedClipIds[0]` が空のときは:
    - (a) ボタンを `disabled` にする (推奨)、または
    - (b) `panel-storyboard.tsx` 側で `disabled` 表示 + tooltip「クリップを選択してください」
  - 配線層で `selectedClipIds.length === 0 ? undefined : onAutoSplit` のように prop を渡さない判断にして、`panel-storyboard.tsx` の `{onAutoSplit && ...}` ガードを活かす。

### MUST-2: `isCustomized` がプリセット適用直後のクリップでも常に true を返す

- 該当箇所: `frontend/src/features/editor/domains/panels/components/bulk-style-confirm.tsx:33-42` (`isCustomized`)
- 問題:
  - `SIGNATURE_FIELDS.every(f => deepEqual(overlay[f], p.overlay[f]))` でプリセット完全一致を判定するが、プリセットの多く (例: `title` / `outlined` / `tiktok-bold-yellow` / `cinematic-title` 等 11 種) は `backgroundColor` / `backgroundOpacity` フィールドを **持たない**。
  - 一方、`handleAddTextClip` (use-timeline-state.ts:717-734) は `defaultTextOverlay` をベースに `initialOverlay` を上書きしているため、新規 text clip は **必ず `backgroundColor: "#000000"` / `backgroundOpacity: 0` を持つ**。
  - 結果: `title` プリセットを drop して作ったクリップを `isCustomized()` に通すと、`deepEqual("#000000", undefined) === false` で false を返し続け、結局どのプリセットとも一致しない → **常に `isCustomized=true`**。
  - 「プリセット適用直後でも『カスタマイズ済み』として確認ダイアログが出る」という UX 劣化。
- 影響: AC-6 「個別カスタマイズしている字幕は確認ダイアログを経て」のリテラルは満たすが、ダイアログの趣旨 (誤操作防止) が無効化される (常に出るので "OK" を無意識に押す習慣化)。
- 推奨対応:
  - プリセットの欠落フィールドは `undefined ↔ default` を等価とみなす:
    ```ts
    function normalizeForCompare(value: unknown, defaultValue: unknown): unknown {
      return value === undefined ? defaultValue : value;
    }
    ```
  - もしくは `defaultTextOverlay` を全プリセット に最初にマージしてから比較する。
  - テストで「`title` プリセットを drop した clip は `isCustomized=false`」を assertion する。

### MUST-3: `bulk-style-confirm.tsx` の `deepEqual` が JSON.stringify ベースでオブジェクトキー順依存

- 該当箇所: `frontend/src/features/editor/domains/panels/components/bulk-style-confirm.tsx:28-30`
- 問題:
  - `JSON.stringify(a) === JSON.stringify(b)` はキー挿入順に依存して結果が変わる。
  - 例: `{ color: "#fff", width: 4 }` と `{ width: 4, color: "#fff" }` は別文字列。
  - `strokes` / `dropShadows` 配列の各要素オブジェクトはコード生成箇所が複数あり (text-presets / panel-presets / inspector の reset / chat-update via LLM)、キー順が揃う保証はない。
  - 同一内容でも誤差判定で `isCustomized=true` になり、MUST-2 と相まってダイアログがほぼ常時出る。
- 影響: 同上 (MUST-2 と複合)。
- 推奨対応:
  - `lodash/isEqual` 等の構造比較 (キー順非依存) を使うか、`fast-deep-equal` を `frontend/package.json` に追加。新規依存追加が避けたい場合は最小自家製で対応。

## NICE

### NICE-1: `text-presets.ts` ↔ `panel-presets.tsx` の `import type` 相互参照

- 該当箇所:
  - `frontend/src/features/editor/domains/panels/components/text-presets.ts:2` `import type { TextPreset } from "./panel-presets";`
  - `frontend/src/features/editor/domains/panels/components/panel-presets.tsx:6` `import { DEFAULT_PRESETS } from "./text-presets";`
- 問題: `import type` なので実行時の循環は発生しないが、型のみの依存方向が双方向で、定数を分離した本来の意図 (関心の分離) が薄れる。
- 推奨対応: `TextPreset` 型を `text-presets.ts` 側か共通 `types.ts` に移し、`panel-presets.tsx` は `text-presets.ts` から型と定数の両方を取得する一方向依存にする。

### NICE-2: `panel-transcript.tsx` のエラー表示が二重分岐

- 該当箇所: `frontend/src/features/editor/domains/panels/components/panel-transcript.tsx:80-94, 136-141`
- 問題:
  - `setState({ status: "error", message: is404 ? "transcript 未生成です。..." : "...", is404 })` で `message` には is404 用の文字列を入れているが、表示側 `state.is404 ? "transcript 未生成 / 分析を先に実行してください" : state.message` で **別の文字列を再分岐**している (message と表示文字列が一致しない)。
  - 同じ情報を 2 経路で持っており、表示分岐ルールがどちらに従うのか曖昧。
- 推奨対応: どちらかに寄せる。`state.message` だけを表示し、`is404` フラグはアイコン / 色分け用に使うのが素直。

### NICE-3: F-B-05 のフェードがテキストクリップに無効

- 該当箇所: `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx:213-229`
- 問題:
  - `clip.textOverlay` がある場合は `VideoClipBody` が呼ばれず、`fadeIn`/`fadeOut` が適用されない。
  - AC-2 の文言は「映像」フェードなので仕様内だが、コード上どこにも明示がない。LLM 生成プリセットから `fadeIn: 1` 付き text clip を作られた時に意図と異なる挙動になる。
- 推奨対応: `clip-sequence.tsx` 上部にコメントで「fadeIn/fadeOut は video/image にのみ適用、text overlay は `animation.enter`/`exit` を使う」と一行明記。または `TextOverlayRenderer` に `fadeIn`/`fadeOut` を渡して `opacity *= fadeOpacity` する。

### NICE-4: `use-timeline-state.ts` の `_trackHistory` / `_trackFuture` を返り値に出していない

- 該当箇所: `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts:195-196` (state 定義) / 746- (return)
- 問題:
  - track history の state 自体は外部に露出していない。`history` / `future` のような統合 view が UI 側で必要になる場面 (例: 「Undo 可能か」インジケータ) で、track history のサイズが見えない。
  - undo/redo ロジックは「先に clip history、空なら track history」の優先順位だが、外部からは見えない (UI 側の指示と挙動が一致しない可能性)。
- 推奨対応:
  - 当面は問題ないが、P1 で `historySize: { clips: number, tracks: number }` のような派生 view を提供すると保守性が向上する。

## AC 充足チェック

| AC | 状態 | 根拠 |
|---|---|---|
| AC-1 (F-C-01) | ✅ | `effectsToFilterString` (clip-effects-css.ts:12-43) で 6 種 → CSS filter 変換、`clip-sequence.tsx:200, 206` で `mediaStyle.filter` に適用、inspector に 6 種スライダー (inspector-panel.tsx:1442-1490)、テスト pass。 |
| AC-2 (F-B-05) | ⚠️ | `VideoClipBody` (clip-sequence.tsx:142-190) で `useCurrentFrame` + `computeFadeOpacity` + `clampFadeFrames` で video/image に適用済。テキストクリップには未適用 (NICE-3)。AC-2 自体は映像対象なので⚠️。 |
| AC-3 (F-A-02) | ✅ | `Track.isSolo` 追加 (types.ts:61)、M/S/L ボタン (timeline.tsx:540-566 / aria-label 明記)、Solo フィルタ (main-composition.tsx:20-21 派生計算)、`track-history.ts` + `commitTrackChange` (use-timeline-state.ts:244-257) で Undo/Redo 対応。 |
| AC-4 (F-B-03) | ✅ (除外) | §0-J で正式除外、P1 で F-B-01 と同時実装予定。 |
| AC-5 (F-D-03) | ✅ | `text-presets.ts` に 21 種 (7 既存 + 14 新規)、id は kebab-case、`panel-presets.tsx:6` で import 切替済み。 |
| AC-6 (F-D-04) | ❌ | BLOCKER-2 によりスタイル適用時にユーザー入力テキストが破壊される。MUST-2/MUST-3 により確認ダイアログが常時発火する。機能要件のリテラルは満たすが UX 上は機能不全。 |
| AC-7 (F-G-01) | ✅ | `panel-transcript.tsx` で jobId 入力 → fetch → segments クリックで `onSeek`、idle/loading/success/error 3 状態固定描画、sidebar / editor.tsx 配線済 (editor.tsx:596-599)。 |
| AC-8 (F-G-03) | ✅ | `panel-storyboard.tsx` で jobId 入力 → fetch、`shots[].start_ms` クリックで `onSeek`、`initialStoryboard` FIXME 削除済 (3_impl.md F-G-03 Step 9)。confidence 表示は §0-C で除外確定。 |
| AC-9 (F-F-04) | ❌ | BLOCKER-1: `cut_points_ms` をタイムライン秒として誤解釈、`clip.start`/`offset` を反映していない。`start=0, offset=0` の特殊ケースでしか正しく動かない。 |
| AC-10 (F-I-01) | ✅ | constants.ts:29 に `"4k": { width: 3840, height: 2160 }`、export-store.ts:3 で `Resolution` union 拡張、export-dialog.tsx:27 にボタン追加、`startExport` が `resolution: "4k"` を POST。 |
| AC-11 (横断品質) | ⚠️ | Vitest 735 全 pass / ESLint 0 error / FIXME 解消は満たす。ただし `tsc --noEmit` に bulk-style-confirm.test.tsx の TS2307 (tester ファイルの相対パス間違い、implementer 責任外)。`"use client"` は必要箇所のみ。 |
| AC-12 (ドキュメント) | △ | `implementation-order.md` の M2/P0 マーク更新は最終コミット予定の `#11` で行うとされているが、本レビュー時点で未実施 (3_impl.md のコミット表は #10 まで)。Phase 5 で実施。 |

## 判定

- BLOCKER: 2 件 / MUST: 3 件 / NICE: 4 件
- **Phase 5 着手は BLOCKER-1 / BLOCKER-2 を解消するまで不可**。MUST-1/2/3 も同周回で対応推奨 (3_impl.md を再リクエストせず implementer に修正リテイクを依頼するのが効率的)。
- BLOCKER 2 件はいずれも「テストが弱い (特殊ケースしか書かれていない / shallow merge を検証していない)」ことが共通原因。修正 PR では「`clip.start != 0` のシナリオ」「`textOverlay.text` 保持」のテストを必ず追加すること。
