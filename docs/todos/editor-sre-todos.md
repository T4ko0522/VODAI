# Editor SRE TODOs

SREレビュー（2026-03-03）に基づくタスク一覧。
優先度: 🔴 Critical → 🟠 High → 🟡 Medium → 🔵 Low

---

## 🔴 Critical

### [x] beforeunload / visibilitychange でデバウンス未フラッシュ問題を修正

- **場所**: `frontend/src/features/editor/stores/workspace-store.ts`
- **問題**: オートセーブのデバウンス（1000ms）中にタブを閉じると編集内容が消える
- **対策**:
  - `window.addEventListener("beforeunload", flushPendingSave)` を追加
  - `document.addEventListener("visibilitychange", () => { if (document.hidden) flushPendingSave() })` を追加
  - エディタのアンマウント時にも flush する

---

### [x] `new Function()` 実行にタイムアウト / サンドボックスを追加

- **場所**: `frontend/src/features/editor/utils/workspace-bundler.ts`
- **問題**: ユーザーコードに無限ループや重い処理があるとメインスレッドが完全にブロックされる
- **対策**:
  - [x] 短期: ビルド中断ボタン（`isBuilding` フラグ + 緊急停止 UI）を追加
  - [x] 中期: Web Worker 内でトランスパイル・実行し、`postMessage` タイムアウト（例: 10秒）で強制終了

---

### [x] IndexedDB スキーマ変更時のマイグレーション関数を実装

- **場所**: `frontend/src/features/editor/utils/workspace-persistence.ts`
- **問題**: `SCHEMA_VERSION` が変わると旧データを `null` 扱いにしてテンプレートで上書きするため、全ユーザーの作業が無言で消える
- **対策**:
  - バージョンごとのマイグレーション関数を実装（例: `migrate_v1_to_v2(raw)`）
  - マイグレーション失敗時のみ `initFromTemplate()` にフォールバック
  - スキーマ変更時は必ずマイグレーション関数をセットで追加するルールを設ける
  - 現状（開発段階）: 実行時マイグレーションは未適用。将来向けに移行フック（`MIGRATIONS`）のみ保持

---

## 🟠 High

### [x] CDN フェッチ失敗時のリトライ + UI 表示を追加

- **場所**: `frontend/src/features/editor/utils/cdn-module-loader.ts`
- **問題**: esm.sh のフェッチ失敗が `fetchErrors` に積まれるだけでユーザーに通知されず、ビルドエラーの原因が不明になる
- **対策**:
  - 指数バックオフで最大 2〜3 回リトライ（`ERR_TRANSIENT` 相当の失敗のみ）
  - `fetchErrors` を `panel-packages.tsx` に表示（失敗パッケージ名とエラー内容を明示）
  - 恒久失敗（404 等）はリトライせずに即エラー表示

---

### [x] 構造化ログをエディタの主要処理に追加

- **問題**: ビルドエラー・CDN フェッチ・IndexedDB の読み書きが計測・追跡できない
- **対策**: 以下のイベントでログを出力する（`projectId` を必ず含める）

  | イベント | 含める情報 |
  |---|---|
  | ビルド成功/失敗 | projectId, duration, errorMessage |
| CDN フェッチ | packageName, version, duration, cacheHit, error |
| IndexedDB save/load | projectId, fileCount, duration, error |
| Error Boundary 発火 | componentName, errorMessage, projectId |

- 実装済み（2026-03-03）:
  - `frontend/src/features/editor/utils/editor-logger.ts` を追加
  - `workspace-bundler.ts` のビルド成功/失敗で構造化ログを出力
  - `cdn-module-loader.ts` のフェッチ（cache hit/成功/失敗）で構造化ログを出力
  - `workspace-persistence.ts` の save/load で構造化ログを出力
  - `error-boundary.tsx` / `panel-error-boundary.tsx` の発火時に構造化ログを出力

---

### [x] 同一プロジェクトをマルチタブで開いた場合の競合を防止

- **場所**: `frontend/src/features/editor/stores/workspace-store.ts`
- **問題**: 同じ `projectId` を2タブで開いて編集すると IndexedDB が last-writer-wins になり一方の変更が消える
- **対策**:
  - `BroadcastChannel` でタブ間にファイル変更を伝搬する
  - または起動時に `localStorage` でタブ占有フラグを立て、競合を検知して警告ダイアログを表示する
- 実装済み（2026-03-03）:
  - `workspace-store.ts` に `localStorage` ベースのタブ占有ロック（heartbeat + stale 判定）を追加
  - 競合タブでは `hasMultiTabConflict=true` とし、autosave を停止して上書き競合を防止
  - `editor.tsx` で競合検知時の警告ダイアログを表示
  - `workspace-store-autosave.test.ts` に競合時/非競合時の保存挙動テストを追加
  - `saveWorkspaceToServer()` 成功後に編集が入ったら `remoteSaveState` / `lastRemoteSavedAt` を未保存状態へ戻すよう修正（誤表示防止）

---

## 🟡 Medium

### [ ] 差分ビルドキャッシュを実装（全ファイル毎回再ビルドを解消）

- **場所**: `frontend/src/features/editor/utils/workspace-bundler.ts`
- **問題**: 1文字の変更で全モジュールを再トランスパイル・再実行するため、ファイル数が増えるとビルドが遅くなる
- **対策**:
  - 変更があったファイルのみ再コンパイルし、未変更ファイルはモジュールキャッシュを再利用する
  - ファイルの内容ハッシュをキーにしたキャッシュを持つ

---

### [ ] undo/redo 履歴をフルコピーから差分方式に変更

- **場所**: `frontend/src/features/editor/hooks/use-timeline-state.ts`
- **問題**: 最大100スナップショット × 全クリップ配列のフルコピーを保持するためメモリを圧迫する
- **対策**:
  - スナップショット全量ではなく前状態との差分（追加/削除/変更されたクリップのみ）を保持する

---

### [ ] Object URL のリークを防止

- **場所**: `frontend/src/features/editor/components/editor.tsx`（メディアインポート処理）
- **問題**: エラー発生時に `URL.createObjectURL()` で生成した URL が `revokeObjectURL()` されずに残り続ける
- **対策**:
  - `try-finally` で必ず `revokeObjectURL()` を呼ぶ
  - コンポーネントアンマウント時に残存 Object URL を全て revoke する cleanup を追加

---

### [ ] CDN モジュールキャッシュの上限を設ける

- **場所**: `frontend/src/features/editor/utils/cdn-module-loader.ts`
- **問題**: `moduleCache`（Map）がセッション中に際限なく増え続ける
- **対策**:
  - LRU キャッシュ（上限例: 50エントリ）に変更する
  - または明示的に「キャッシュクリア」ボタンを提供する

---

## 🔵 Low

### [ ] esm.sh への単一依存を解消（フォールバック CDN）

- **場所**: `frontend/src/features/editor/utils/cdn-module-loader.ts`
- **問題**: esm.sh がダウンすると新規パッケージインストールが全滅する
- **対策**:
  - esm.sh 失敗時に `cdn.jsdelivr.net/esm` や `unpkg.com` へフォールバックする
  - または使用頻度の高いパッケージはバンドルに含める（`STATIC_MODULES` 化）

---

### [ ] Error Boundary のカバレッジを確認・補完

- **問題**: `error-boundary.tsx` が存在するが、全パネル・サブコンポーネントをカバーしているか不明
- **対策**:
  - 各パネルコンポーネント（`panel-*.tsx`）が Error Boundary でラップされているか確認する
  - カバーされていないものに `PanelErrorBoundary` を追加する

---

### [ ] `__scratch__` プロジェクトの扱いを明確化

- **場所**: `frontend/src/features/editor/components/editor.tsx`
- **問題**: `projectId` が取得できない場合に `"__scratch__"` キーで IndexedDB に保存されるが、意図しない混入が起きうる
- **対策**:
  - scratch モードであることを UI で明示する
  - scratch データが正規プロジェクトに影響しないことをテストで保証する
