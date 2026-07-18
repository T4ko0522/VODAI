# 設計書：Editor Auto-Save（VODAI / Frontend Editor）

## 1. 位置づけとスコープ

### 1.1 目的

VODAI のエディタ（`frontend/src/features/editor/`）に **Canva 風の自動保存** を導入する。
ユーザーがヘッダーの保存ボタンを押さなくても、編集中のワークスペース（コード / タイムラインを焼き込んだファイル群 / メディア参照）が一定間隔でサーバーに自動保存される状態を作る。

### 1.2 背景

* 現状の保存は **手動トリガーのみ**。`workspace-store.saveWorkspaceToServer()` を以下 2 経路でしか呼んでいない。
  * ヘッダーの保存ボタン（`editor.tsx:516`）
  * エクスポート開始前のフォールバック（`editor.tsx:849`）
* 長時間の編集中に離席・タブクラッシュ・誤閉じが発生すると **未保存変更が消失** する。
* チャット駆動編集では LLM 適用後の状態を「保存し忘れる」事故が起きやすい。

### 1.3 スコープ

**対象**

* タイムライン編集 / コードエディタ編集 / インスペクタによるプロパティ変更 / メディア追加など、**workspace files に最終的に反映される全変更**
* 既存 `POST /api/v1/projects/{projectId}/workspace/save` を保存窓口として再利用する（パターン A：ドキュメント全体保存）
* **保存はすべて自動保存に一本化する**。ヘッダーの手動保存ボタンは廃止し、ユーザーが保存タイミングを意識しない UX を作る

**非対象（今回の実装範囲外）**

* オフライン編集サポート（IndexedDB / Service Worker / 再接続マージ）
* 別ユーザーとのリアルタイム共同編集（WebSocket / CRDT / OT）
* operation ベースの差分保存（パターン B。将来移行候補としてのみ言及）
* `saveWorkspaceToServer` 自体のサーバー側ストレージ実装変更（既存の MinIO + manifest 構造を踏襲）

## 2. 前提

* 編集中の状態は **メモリ上（Zustand: `useWorkspaceStore`）が正本**。ブラウザローカル永続化はしない。
* タイムライン編集は `useTimelineState()` がメモリで CRUD し、`syncTimelineToCode` 経由で `src/clips/*.tsx` および `timeline-data.ts` に焼き込まれて初めて workspace files の変更となる。
* タイムラインマーカーは `src/timeline-data.ts` の `markers` に含め、既存 workspace files の保存 API に相乗りしてプロジェクト単位で永続化する。バックエンド API は追加しない。
* `frontend` は CRUD レイヤーであり、ジョブ制御・状態遷移は持たない（`.claude/rules/backend/typescript-backend.md`）。自動保存は **薄い CRUD（PUT 相当）の連打** として設計する。
* IndexedDB は使わない（オフライン編集を要件から外す方針）。`localStorage` は UI 設定の保持には使えるが、編集データ本体は保存しない。

## 3. 用語

| 用語 | 定義 |
| --- | --- |
| workspace files | `useWorkspaceStore.files: Map<string, WorkspaceFile>`。コード/JSON/メディア参照を含む保存単位 |
| dirty | サーバーに反映されていないローカル変更がある状態。`clean-snapshot.ts` の保持内容と現在の files に差分がある |
| autosave スケジューラ | 変更検知 → debounce → `saveWorkspaceToServer()` 呼び出しを担う新規モジュール |
| baseRevision | 保存リクエスト送信時点で「ローカルが基準としていたサーバー状態」を識別する値。当面は `lastRemoteSavedAt`（ISO 文字列）で代替 |
| 明示的 flush | スケジューラの debounce を貫通させる即時保存。エクスポート前 / conflict 解消の「上書き」選択時 / 開発デバッグ用途のみ。**通常の UI からは公開しない** |

## 4. 現状の整理

### 4.1 既存実装（変更しない部分）

* `useWorkspaceStore`
  * `files: Map<string, WorkspaceFile>` — 保存対象の正本
  * `remoteSaveState: "idle" | "saving" | "success" | "error"`
  * `lastRemoteSavedAt: string | null`（ISO）
  * `remoteSaveError: string | null`
  * `saveWorkspaceToServer(): Promise<boolean>` — 二重実行ガード / hydration ガード / scratch 除外を内包
* `clean-snapshot.ts` — 保存成功時に files のコピーを保持。dirty 検知の基準として再利用する
* `workspace-api.ts` — `POST /workspace/save` / `GET /workspace/load`、ロギング `editor.api.save` / `editor.api.load`
* `editor.tsx` の保存前 `syncTimelineToCode` 呼び出し / アップロード中の保存抑止ロジック（auto-save スケジューラに移植する）

### 4.2 既存実装の課題（自動保存導入で解消する点）

| # | 課題 | 解決方針 |
| --- | --- | --- |
| C1 | dirty 検知が UI（gutter indicator）にしかなく、保存トリガーに使えていない | files の変更を Zustand subscribe で検知し dirty フラグを保存系に持たせる |
| C2 | 「未保存のままタブを閉じる」事故への対策が無い | `beforeunload` で警告を出す |
| C3 | 別タブで同プロジェクトを編集した場合、後勝ちで上書きされる可能性 | `baseRevision`（= `lastRemoteSavedAt`）を送信して 409 検知。当面は警告のみ |
| C4 | 自動保存とエクスポート前保存が混在しても整合する保証が無い（手動保存は廃止） | 単一のスケジューラに集約し、debounce・明示的 flush・進行中保存・キュー再評価を一本化 |

## 5. アーキテクチャ概要

```text
[Editor 操作]
  │
  ▼ updateFile / createFile / deleteFile / setPackageDependencies / hydrate
[useWorkspaceStore.files] ← Zustand
  │
  ▼ subscribe (selector: files)
[autosave-scheduler]  (新規 / domains/workspace/state/autosave-scheduler.ts)
  │   - clean-snapshot との比較で dirty 判定
  │   - debounce 1500ms（既定値、constants.ts に定義）
  │   - ガード: hydrating / scratch / メディアアップロード中 / 既に saving
  │   - 進行中 save の完了待ち → 後続 dirty が残れば再スケジュール
  │
  ▼ saveWorkspaceToServer()  (既存 / workspace-store)
[POST /api/v1/projects/{id}/workspace/save]
  │
  ▼ レスポンス
- 200: lastRemoteSavedAt 更新, clean-snapshot 上書き, status=success
- 409: status=conflict（新設）, ユーザーに通知
- 5xx/network: status=error, 指数バックオフで再試行
```

**設計上の核**

* **保存方式はパターン A（全体保存）を踏襲**。既存の MinIO + manifest 構造はそのまま、operation ベースには移行しない。
* **dirty の真実は clean-snapshot との比較**。「pendingChanges 配列」を別途持たない（全体保存方式では不要かつ整合性リスク）。
* **スケジューラは workspace-store の外**に置く。store は引き続き「state + 単一の保存アクション」だけを担い、トリガー戦略はスケジューラに閉じる。

## 6. 状態モデル

### 6.1 既存 state の拡張

`useWorkspaceStore` に以下を追加する。

```ts
type WorkspaceState = {
  // ...既存...
  remoteSaveState: "idle" | "dirty" | "saving" | "success" | "error" | "conflict"
  // 既存の "idle" の意味を保ち、新設 "dirty" / "conflict" を追加
  isDirty: boolean
  retryCount: number              // 連続失敗時のバックオフ計算用
  nextRetryAt: number | null      // ms epoch。UI で「○秒後に再試行」を出す用途
};
```

* `remoteSaveState`
  * `idle` — 初期 / 直前に save 成功し dirty が立っていない
  * `dirty` — 未保存変更あり、debounce 中
  * `saving` — リクエスト送信中
  * `success` — 直前の save が成功（`lastRemoteSavedAt` が更新済み）
  * `error` — ネットワーク/5xx 等の transient 失敗
  * `conflict` — 409。ユーザー操作（再読み込み or 強制上書き）が必要
* `isDirty` は selector の利便性のため state でも持つ（clean-snapshot との突合は scheduler が行い、結果を store に書く）。

### 6.2 SaveStatus と UI 表示の対応

ヘッダー保存ボタンは廃止するため、UI の表示先は **StatusBar とトースト・タブタイトルのみ** とする。

| state | StatusBar 表示 | 補助 UI |
| --- | --- | --- |
| idle | 「保存済み」または非表示 | — |
| dirty | 「未保存の変更あり」 | — |
| saving | 「保存中…」 | — |
| success | 「保存済み（HH:mm）」 | — |
| error | 「保存に失敗。再試行中…」 | リトライ上限到達時のみエラートースト + 「再試行」ボタン |
| conflict | 「他の編集と競合しました」 | 必須トースト + 「最新を読み込む」/（任意で）「このタブで上書き」ダイアログ |

## 7. トリガー設計

### 7.1 採用方針

* **debounce 駆動を主、操作終了駆動を従、間隔保存はフォールバック**。
* 純粋な周期保存（30s ごと）は採用しない。dirty 駆動 + debounce で十分かつ通信節約になる。

### 7.2 トリガー一覧

| 種別 | トリガー条件 | 遅延 |
| --- | --- | --- |
| 連続編集 | files の変更を検知し dirty 化 | 1500ms debounce |
| ドラッグ/リサイズ完了 | timeline の操作終了で `syncTimelineToCode` が走り files が更新される時 | 上記 debounce に合流 |
| エクスポート前 | エクスポート開始時に内部的に `flushNow()` を呼び、保存完了を待ってからジョブ投入 | 即時（debounce を貫通） |
| conflict 解消（上書き） | conflict 状態でユーザーが「このタブで上書き」を選択した時 | 即時。直前の `currentRevision` を baseRevision として再 POST |
| エラー時の手動再試行 | リトライ上限到達後にユーザーがトーストの「再試行」を押下 | 即時。retryCount を 0 に戻す |
| ページ離脱 | `beforeunload` | 警告ダイアログのみ。fetch は確実性が無いため挑戦しない（※9.4） |
| 失敗からの再試行 | 直前の save が transient 失敗 | 指数バックオフ（後述 §11） |

> 通常 UI に「保存」ボタン相当は出さない。`flushNow()` は内部 API として scheduler に閉じ、上記の限定経路からのみ呼び出す。

### 7.3 debounce の実装ポイント

* 既存の `shared/debounce` を再利用する（同期処理を許容するシンプルな実装）。
* タイマーは **scheduler モジュール内のクロージャ変数** で保持し、storage には漏らさない。
* タイマー中に新たな変更が来たらタイマーをリセット（trailing edge）。

### 7.4 「ドラッグ中は files が変わらない」設計に依存する

タイムラインのドラッグ/リサイズ中は `useTimelineState` のローカル状態だけが動き、`syncTimelineToCode` で `src/clips/*.tsx` / `src/timeline-data.ts` に焼き込まれて初めて files に反映される。コードエディタはデバッグ用で、ユーザーの実体験はチャット経由の LLM コード生成と timeline 操作なので、`useTimelineToCodeSync` を **コードタブ表示中のみ** に絞ると典型ケースで autosave が起動しない。

そこで `syncTimelineToCode` を **既存クリップファイルでは `CLIP_PROPS_BEGIN` / `CLIP_PROPS_END` で囲まれた `clipProps` ブロックのみを差し替え、レンダラ本体は保持する** 形に変更する（`timeline-data-codegen.ts` の `patchClipPropsBlock`）。timeline 所有のメタデータ（速度・スケール・フリーズ位置・テキストスタイルなど clipProps に格納される値）は更新されつつ、LLM やコードエディタが書いたカスタムレンダラ本体は破壊されない。

* **採用**: `useTimelineToCodeSync` を **常時有効化**（`enabled: true`）し、timeline 編集が即座に files に反映されるようにする。LLM カスタムは patch 化で保護される。
* **採用**: `beforeFlush` の `syncTimelineToCode` も保持。エクスポート前 (`flushNow({ trigger: "export-prep" })`) で確実に最新 timeline を焼き込む。
* **保護条件**: 既存ファイルが `CLIP_PROPS_BEGIN` / `CLIP_PROPS_END` マーカを持つこと。マーカ無しのフルカスタムファイルは `patchClipPropsBlock` が `null` を返し、ファイルはそのまま保持される（timeline 由来のメタデータが反映されない代わりにユーザー/LLM の編集が破壊されない）。
* **クリップ追加/削除**: 新規追加はテンプレートまるごと `createFile`、削除は `deleteFile`（既存仕様維持）。
* 別案（採らない）: `enabled: isCodeEditorVisible` のゲート（旧仕様）— コードエディタはデバッグ用で常用されないため autosave が機能しなくなる。
* 別案（採らない）: clip ファイル全体を常に上書きする — LLM/カスタムレンダラが破壊される。

## 8. 保存方式

### 8.1 採用：パターン A（ドキュメント全体保存）

* 既存 `POST /api/v1/projects/{projectId}/workspace/save` をそのまま使う。
* リクエスト body は既存どおり `{ files: ApiWorkspaceFile[] }`。
* レスポンスは既存どおり `{ saved_at, artifact_id, file_count, bytes }`。

### 8.2 拡張：baseRevision の追加

楽観ロック導入のため、リクエストに **baseRevision を追加** する。

```http
POST /api/v1/projects/{projectId}/workspace/save
Content-Type: application/json

{
  "baseRevision": "2026-05-08T09:30:12.345Z",   // = 直前の lastRemoteSavedAt
  "files": [ ... ]
}
```

サーバー側の挙動（フェーズ 2 で実装、後述 §16）

* `baseRevision` が `null` または現在の `saved_at` と一致 → 通常保存、新しい `saved_at` を返す
* 不一致 → `409 Conflict` を返す

```http
HTTP/1.1 409 Conflict
{
  "code": 409,
  "message": "REVISION_CONFLICT",
  "currentRevision": "2026-05-08T09:31:00.000Z"
}
```

* baseRevision 比較は **artifact レコードの最新 `saved_at`** をソースオブトゥルースとする（manifest.json は MinIO に書く前後で齟齬が起きるため使わない）。
* 当面 `currentRevision` だけ返し、`latestDocument` の同梱はしない（クライアント側で再 `GET /workspace/load` を促す）。

### 8.3 パターン B（差分保存）への移行可能性

* 現時点では採用しない。
* 将来共同編集を視野に入れる際、`POST /workspace/operations` を別途追加する余地を残す。
* 本設計はパターン A 前提で書くが、`autosave-scheduler` のインターフェースは `flush()` を 1 メソッドにすることで差分送信への切替を将来の局所変更に閉じ込める。

## 9. dirty 検知と差分

### 9.1 比較対象

* `clean-snapshot.ts` の `getCleanSnapshot()` を「サーバー側の最終確定状態」として扱う。
* dirty 判定は以下を全て満たすもの。
  * 各 path について `cleanSnapshot.get(path)?.content !== files.get(path)?.content`、または
  * dataUrl / mimeType / storageObjectKey の差分、または
  * path の追加・削除

### 9.2 実装方針

* scheduler が `useWorkspaceStore.subscribe` で files の変更通知を受ける。
* 通知ごとに `computeIsDirty(files, cleanSnapshot)` を計算し、変化があれば store の `isDirty` / `remoteSaveState` を更新する。
* 計算負荷を抑えるため、**files の Map インスタンス参照が変わった時だけ** 再評価する（`updateFile` 等のアクションは常に新しい Map を返している前提）。

### 9.3 hydration との整合

* `hydrateWorkspace` 完了直後は `setCleanSnapshot(files)` 済みなので必ず非 dirty。
* hydrate 中（`hydrationState !== "ready"`）は scheduler を停止する。

### 9.4 ページ離脱時

```ts
window.addEventListener("beforeunload", (event) => {
  const { remoteSaveState, isDirty } = useWorkspaceStore.getState();
  if (isDirty || remoteSaveState === "saving" || remoteSaveState === "error") {
    event.preventDefault();
    event.returnValue = "";
  }
});
```

* `navigator.sendBeacon` での緊急保存は **採用しない**。理由は次の通り。
  * `saveWorkspaceToServer` は MinIO への複数アップロードを伴い、Beacon の容量・形式制約に乗らない。
  * Beacon が成功しても manifest 整合の保証が弱く、整合性失敗の方がリスクが大きい。
* ダイアログで離脱を引き留めるだけでも、**ブラウザ閉じ事故の主たるユースケースに対しては十分** と判断する。

## 10. ガード条件

scheduler は以下を満たす時のみ保存リクエストを発火する（明示的 flush も同じガードを通す）。

| 条件 | 取得元 | 違反時の挙動 |
| --- | --- | --- |
| `projectId` が非 null かつ scratch でない | `useWorkspaceStore` | 完全停止（dirty も無視） |
| `hydrationState === "ready"` | `useWorkspaceStore` | 停止。ready 移行で再評価 |
| `isDirty === true` | scheduler 計算 | スケジュール不要 |
| 進行中の save が無い | `inFlightSavePromise` | save 完了後に再評価し、まだ dirty なら次の保存をスケジュール |
| メディアアップロード中でない | `media[].status !== "uploading"` の集約 | dirty を維持したまま skip。アップロード完了で再スケジュール |
| ネットワーク前提のエラー回数が上限内 | scheduler の `retryCount` | 上限到達でユーザー操作待ち（手動再試行） |
| `remoteSaveState !== "conflict"` | store | conflict 解消（再 hydrate or 強制上書き）まで停止 |

## 11. リトライ／エラー処理

### 11.1 transient 失敗（ネットワーク / 5xx）

* 指数バックオフ：`min(1000 * 2^retryCount, 30_000)`（上限 30s、最大試行 5 回）
* 各リトライまでに **dirty が更新された場合は最新の files を再送**（pending 配列方式ではないため自動的にそうなる）。
* 上限到達後は `remoteSaveState=error` を保持し、scheduler は次の dirty 化、またはエラートーストの「再試行」ボタンによる `flushNow({ trigger: "retry" })` を待つ。

### 11.2 permanent 失敗（4xx 系）

| HTTP | 扱い | 対応 |
| --- | --- | --- |
| 400 | バリデーション失敗 | リトライしない。エラートースト表示 + 状態を `error` に固定。原因表示（path 不正、合計サイズ超過等） |
| 401/403 | 認証切れ | リトライしない。再ログイン誘導 |
| 404 | プロジェクト不在 | リトライしない。エディタを離脱 |
| 409 | revision conflict | `remoteSaveState=conflict`、ユーザー通知。再 hydrate or 強制上書きを選ばせる |
| 413 | サイズ超過 | リトライしない。原因（合計サイズ）を表示 |

### 11.3 conflict（409）対応の UX

* StatusBar / トースト：「他のタブまたは別端末で編集されました。最新版を読み込むと未保存変更は失われます」
* ユーザーに 2 択を提示
  * **最新を読み込む**：`hydrateWorkspace(projectId)` を再実行。ローカル変更は破棄。
  * **このタブの内容で上書き**：直近の `currentRevision` を使って再 POST（baseRevision を更新）。**警告必須**。
* MVP では「最新を読み込む」のみを提供してもよい（「上書き」は後追い実装）。

### 11.4 保存中追加編集

```text
A: dirty → save 開始（saving）
B: 保存中に追加編集 → isDirty=true（再度立つ）
C: A の応答を受領
   - 成功なら clean-snapshot を A の files で更新 → B の差分が dirty として残る
   - 直後に scheduler が B 用の保存をスケジュール
```

このフローは **clean-snapshot 上書きと dirty 再評価の順序** が肝。`saveWorkspaceToServer` 内で「保存に渡した files のスナップショット」を別途取り、応答 200 後にそのスナップショットで `setCleanSnapshot` する。これにより B の編集を誤って保存済み扱いにしない。

## 12. Undo/Redo との関係

* Undo/Redo は `domains/timeline/state/timeline-history.ts` に閉じる既存設計を維持する。
* Undo の結果として files が変わるため、**Undo 自身が dirty 化のトリガーになる**。
* operation ベース保存ではないため、Undo 後の状態を独立した変更として扱う形になる（Canva 風設計と同等）。

## 13. UI / フィードバック

### 13.1 表示要素

* **ヘッダー保存ボタンは削除する**。auto-save に一本化するため UI 上の保存トリガーは持たない。
* **StatusBar**: 既存の `isSaving` ベースの表示を、§6.2 の SaveStatus に基づく拡張に置き換える。これが唯一の常設表示。
  * `lastRemoteSavedAt` を相対時刻（「数秒前」）と絶対時刻のホバー表示で見せる。
  * `dirty` / `saving` / `error` / `conflict` で文言・色合いを切り替える（既存トーンの範囲内）。
* **トースト**: `error`（リトライ上限到達）と `conflict` の時にだけ出す。`saving` / `dirty` 遷移ではトーストは出さない（うるさい）。
  * エラートーストには「再試行」ボタンを置き、押下で `flushNow({ trigger: "retry" })` を呼ぶ。
  * conflict トーストには「最新を読み込む」を置く（フェーズ 2）。
* **タブタイトル**: §13.3 の未保存ドット。

### 13.2 アクセシビリティ

* `aria-live="polite"` の領域に SaveStatus テキストを反映し、保存状態の遷移をスクリーンリーダーに伝える。
* エラートースト/conflict ダイアログのアクションボタンは通常のフォーカス・キーボード操作を満たす（既存の shadcn Toast / Dialog の流儀に従う）。

### 13.3 「未保存ドット」

* タブタイトルの先頭に `●` プレフィックスを付与（dirty 時のみ）。
  * 例: `● my-project — VODAI`
* 実装は `useEffect` で `document.title` を制御。SSR には影響しない。

## 14. ロギング

### 14.1 既存ログの拡張

`logEditorEvent("info" | "warn" | "error", "editor.api.save", { ... })` に **保存トリガー種別** を追加する。

```ts
type AutoSaveTrigger = "auto-debounce" | "manual" | "export-prep" | "retry";
type SavePayload = {
  projectId: string
  fileCount: number
  duration: number
  error: string | null
  trigger: AutoSaveTrigger
  baseRevision: string | null
  retryCount: number
};
```

### 14.2 新設イベント

| event | level | 発火条件 | フィールド |
| --- | --- | --- | --- |
| `editor.autosave.scheduled` | debug | debounce タイマー開始時 | `projectId`, `delay`, `dirtyPaths`(数のみ) |
| `editor.autosave.skipped` | info | ガード違反で発火しなかった時 | `projectId`, `reason` |
| `editor.autosave.conflict` | warn | 409 受領時 | `projectId`, `clientBaseRevision`, `serverRevision` |
| `editor.autosave.giveup` | error | リトライ上限到達 | `projectId`, `retryCount`, `error` |

### 14.3 機密情報の取り扱い

* files の content は絶対にログ出力しない（dirty なファイル数とパス数のみ）。
* `path` のログ化はファイル名の先頭ディレクトリだけに留める（例: `public/...`, `src/clips/...`）。

## 15. テスト方針

### 15.1 単体（Vitest）

* `autosave-scheduler.test.ts`
  * dirty 化 → 1.5s 経過で `saveWorkspaceToServer` が 1 回呼ばれる
  * 連続編集で debounce タイマーがリセットされる
  * 保存中の追加編集が新規スケジュールを誘発する
  * ガード（hydrating / scratch / uploading）で skip される
  * 409 受領で `remoteSaveState=conflict`、以後スケジュールしない
  * 5xx で指数バックオフ、上限で停止
* `workspace-store` の `remoteSaveState` 拡張に対する既存テスト調整
  * `dirty` 状態が `setCleanSnapshot` で `idle` に戻ること
  * 保存中追加編集後に `success → dirty` 遷移すること

### 15.2 結合（Vitest + MSW）

* MSW で `/workspace/save` をスタブし、200/409/500 を返した時の store 遷移を検証。
* hydrate → 編集 → 自動保存 → 再 hydrate のラウンドトリップ。

### 15.3 手動 E2E チェックリスト

* 何もしないで 30 秒放置 → リクエストが飛ばないこと
* 1 文字編集 → 1.5 秒後に 1 リクエスト、success 表示
* 10 秒間ずっと入力 → 入力停止後 1.5 秒で 1 リクエスト
* 別タブで保存 → このタブで編集 → 409 conflict UI 表示
* `disconnect`（DevTools Offline）→ error 表示 → reconnect 後にリトライで成功

### 15.4 禁止事項（プロジェクトルール準拠）

* `time.Sleep` 相当の flaky な実時間待ちはテストに入れない。debounce は **fake timers** で進める（`vi.useFakeTimers()`）。

## 16. 段階的導入

### フェーズ 1：基本自動保存（今回の主目標）

1. `autosave-scheduler.ts` 新設（debounce + dirty 検知 + 再試行）
2. `workspace-store` の state 拡張（`isDirty`, `dirty` / `conflict` ステータス, `retryCount`, `nextRetryAt`）
3. `editor.tsx` で scheduler を起動、`syncTimelineToCode` を save 直前フックに統合
4. **`header.tsx` から保存ボタンと関連 props を削除**、`editor.tsx` 側の prop 渡しと `editor.tsx:516` の手動保存ハンドラを撤去
5. エクスポート前フォールバック（`editor.tsx:849` 周辺）を `flushNow({ trigger: "export-prep" })` に置き換え
6. StatusBar への保存状態集約 / タブタイトル未保存ドット / `beforeunload` 警告
7. ロギング拡張（`trigger` フィールド、新設イベント）
8. エラートーストの「再試行」ボタン

> このフェーズだけで Canva 風の体験は成立する（baseRevision なし＝後勝ち）。

### フェーズ 2：楽観ロック

1. サーバー側 `POST /workspace/save` に `baseRevision` 受け入れを追加（ボディに optional フィールド）
2. artifact レコードに `saved_at` のみで突合（既存カラムを活かす）
3. クライアントの送信に `baseRevision` を含める
4. 409 ハンドリング UX 実装

### フェーズ 3（任意）：保存履歴・復元

1. `design_versions` 相当の履歴テーブル導入検討（既存 manifest.json でも代用可）
2. UI から履歴一覧 / プレビュー / 復元

### フェーズ 4（任意）：差分保存・共同編集

* 必要性が確認できた時点で改めて設計する。本設計の責務外。

## 17. 既存実装との差分一覧

| 対象ファイル | 変更内容 |
| --- | --- |
| `frontend/src/features/editor/domains/workspace/state/workspace-store.ts` | state に `isDirty`, `retryCount`, `nextRetryAt` を追加。`remoteSaveState` に `dirty` / `conflict` を追加。`saveWorkspaceToServer` 内で「保存リクエスト時点の files スナップショット」を保持し、成功時に clean-snapshot をその値で上書き |
| （新規）`frontend/src/features/editor/domains/workspace/state/autosave-scheduler.ts` | dirty 検知 + debounce + retry スケジューラ。`startAutosave(projectId)` / `stopAutosave()` / `flushNow()` を export |
| `frontend/src/features/editor/domains/workspace/services/workspace-api.ts` | `saveWorkspaceToApi` のリクエストに `baseRevision` を含める。レスポンス 409 を `RevisionConflictError` として throw する型を追加 |
| `frontend/src/features/editor/domains/layout/components/editor.tsx` | 起動時に `startAutosave(projectId)`、unmount で `stopAutosave()`。**ヘッダー保存ボタンの onClick / 関連 state（`remoteSaveState` の prop 渡し等）を削除**。エクスポート開始時のフォールバック（`editor.tsx:849` 周辺）は `flushNow({ trigger: "export-prep" })` に置き換え、保存完了を await してから `exportActions.startExport()` を呼ぶ |
| `frontend/src/features/editor/domains/layout/components/header.tsx`（既存） | **保存ボタン（`Save` / `Loader2` 表示する `onSave` ボタン）を削除**。`onSave` / `isSaving` / `savedAt` / `saveError` props と `saveStatusLabel` 関連の表示ロジックを撤去。保存状態の文言は StatusBar に集約 |
| `frontend/src/features/editor/constants.ts` | `AUTOSAVE_DEBOUNCE_MS = 1500`、`AUTOSAVE_MAX_RETRY = 5`、`AUTOSAVE_BACKOFF_BASE_MS = 1000`、`AUTOSAVE_BACKOFF_CAP_MS = 30_000` を追加 |
| `frontend/src/features/editor/domains/layout/components/status-bar.tsx`（既存） | SaveStatus 拡張表示（`dirty` / `error` / `conflict` の文言と色合い、`lastRemoteSavedAt` の相対時刻＋ホバーで絶対時刻） |
| `frontend/src/app/api/v1/projects/[projectId]/workspace/save/route.ts` | （フェーズ 2）`baseRevision` 受け入れ。artifact の `saved_at` と比較し不一致なら 409。リクエスト schema (`SaveWorkspaceRequestSchema`) に optional フィールド追加 |
| `frontend/src/app/api/v1/projects/[projectId]/workspace/schema.ts` | （フェーズ 2）schema に `baseRevision: z.string().datetime().nullable().optional()` を追加 |

## 18. 非対応項目（明示）

* オフライン編集 / IndexedDB / Service Worker による編集データ同期
* 別ユーザーとのリアルタイム同期（WebSocket / CRDT / OT）
* operation ベース差分保存・undo の operation 化
* `latestDocument` を 409 レスポンスに同梱した自動マージ
* `navigator.sendBeacon` を使った unload 時保存

## 19. リスクと緩和策

| リスク | 影響 | 緩和策 |
| --- | --- | --- |
| files の Map 参照が頻繁に作り直されることで scheduler の subscribe が過剰発火 | CPU 負荷、保存頻度過多 | scheduler 側で計算を `requestIdleCallback` 経由にし、debounce で吸収。computeIsDirty は Map size とパスのハッシュで早期 return |
| 大規模プロジェクトで save リクエストの所要時間が debounce より長くなる | dirty が常にあって保存が積みっぱなしになる | scheduler は「進行中 save の完了 → 後続再評価」で 1 つだけ走るように直列化 |
| timeline → code の同期失敗が saved 扱いになる | エクスポート結果と編集状態の乖離 | save 直前の `syncTimelineToCode` を必須化。同期失敗時は scheduler が dirty を維持しエラー化 |
| 自動保存ノイズ（マウスホバーで dirty 化） | ノイズ保存、課金/通信浪費 | dirty 検知は files の content / metadata のみを見る。UI state（hover, selection）は files に書かない既存設計を維持 |
| 「上書きしますか？」UX が不明瞭で意図せずデータ損失 | データ損失事故 | フェーズ 2 では「最新を読み込む」のみ提供。「上書き」は専用の二重確認ダイアログを設ける |

## 20. オープンクエスチョン

* `lastRemoteSavedAt` を baseRevision として使う場合、ms 精度で十分か？（artifact の `updated_at` カラム精度に依存）
* `useTimelineState` のドラッグ中状態をどこまで「files の更新前の中間状態」と見なすか。プレビュータブと code タブで同期挙動が違うため、UI 設計者と要すり合わせ。
* タブタイトルの未保存ドットの優先度（プロジェクトタイトルが長い場合の省略表示と競合する）。

## 21. 参考設計との対応

| Canva 風設計（提示版） | VODAI 採用方針 |
| --- | --- |
| SlideDocument を保存 | workspace files (Map<path, WorkspaceFile>) を保存 |
| revision: number | `lastRemoteSavedAt`（ISO 文字列）を当面の baseRevision として使用 |
| operations 配列 | 採用しない（パターン A 全体保存） |
| `pendingChanges` | 不要（dirty フラグ + clean-snapshot 比較で表現） |
| 1500ms debounce | そのまま採用（`AUTOSAVE_DEBOUNCE_MS`） |
| 409 conflict ハンドリング | フェーズ 2 で導入。MVP は「最新を読み込む」のみ |
| beforeunload 警告 | 採用 |
| IndexedDB 不使用 | 採用 |
| 画像は assetId 参照 | 既存の `storageObjectKey` 参照方式が等価。再アップロードは行わない |
| Undo/Redo は別管理 | `timeline-history.ts` を維持 |
| WebSocket 共同編集 | 非対象 |

## 22. Phase 1 の既知の制約

* `flushNow({ trigger: "export-prep" })` が `false` を返すとエクスポートを中断してトーストを出す。アップロード中・保存失敗中など正当な理由で保存できないケースをカバーするが、リトライ上限到達後は手動でトーストの「再試行」を押す必要がある。
* `baseRevision` (楽観ロック) が未実装のため、別タブ・別端末での同時編集は後勝ちで上書きされる。Phase 2 で 409 ハンドリングと合わせて導入する。
* クリップファイルが `CLIP_PROPS_BEGIN` / `CLIP_PROPS_END` マーカを持たない場合、`syncTimelineToCode` は patch を諦めてファイルをそのまま残す。timeline 由来の `clipProps` 更新は反映されず、レンダラはマーカ追加までクリップ更新を受け取れない。LLM 生成テンプレートがマーカを保持し続けることが前提。
