# 0. Acceptance — 嗜好メモリ Phase 9 基盤 + F-L-02 受入条件

各 AC は `5_final.md` で充足判定する。Definition of Done は **全 AC ✅ + Opus/Codex 二票レビュー BLOCKER 0 + frontend lint / Vitest が緑** であること。

## AC-1: preference CRUD API 3 本が動く

- [ ] `GET /api/v1/preferences` が認証済みユーザーに対し以下を返す
  - 自分の `preference_profiles` レコード一覧 (`is_deleted = false` のみ)
  - 各レコードに `effective_weight` (指数減衰後) が計算済みで含まれる
  - カテゴリ別グループ化 (key の第一階層) はクライアント側でやってもサーバ側でやっても OK だが、どちらかに決めて DTO 型に反映する
- [ ] `PATCH /api/v1/preferences/:id` が以下を許容する
  - `weight` (0.1 〜 100.0 範囲、設計書 §5.3 準拠) の更新 — **API は 100.0 上限まで許容** (DB CHECK + 設計書整合)。UI スライダーは AC-2 のとおり 10.0 を上限とするが、API スキーマでは 100.0 まで受ける
  - `title` / `content` / `tags` の更新
  - 更新時に `source` を `manual` に強制書き換え (設計書 §3.3、リクエストボディには `source` を含めない)
  - 他人のレコードを更新しようとしたら 404 (RLS / `.eq("user_id", userId)` で他人レコードは見えず not found 扱い)
- [ ] `DELETE /api/v1/preferences/:id` が論理削除を行う
  - `is_deleted = true`, `deleted_at = now()` を設定
  - レスポンスは 204 No Content
  - 既に論理削除済みのレコードは 404 で扱う
- [ ] 全エンドポイントが入力 Zod スキーマで検証され、不正入力は 400 を返す
- [ ] 全エンドポイントがログを残す (requestId + userId + action)

## AC-2: Settings UI が動く

- [ ] `/settings/preferences` ページが認証必須。未ログイン時は **既存 `(authed)/layout.tsx` の `unauthorized()` 経由で `/unauthorized` ページへ遷移** (Phase 2 planner の決定 P-06 を参照。AC-2 旧記述の `/login` は実態と乖離していたため修正)
- [ ] カテゴリ別アコーディオン (`subtitle` / `color` / `tempo` / `audio` / `layout` / `general`) で一覧表示
- [ ] 各嗜好行に: title, tags badge, weight スライダー (**UI レンジ 0.1〜10.0**: API/DB は 0.1〜100.0 を許容するが、Settings UI からの手動操作は 0.1〜10.0 に制限する), effective_weight ゲージ, source アイコン, 削除ボタン
- [ ] weight スライダーは `onChange` で楽観的更新 → `PATCH` API → 失敗時は元に戻す
- [ ] サーバから 0 件返却された場合、空状態 UI (「まだ嗜好が学習されていません」+ 説明文) を表示
- [ ] ローディング / エラー状態が明示的 (`feedback_server-side-auth.md` に従い session check は Server Component / `(authed)/layout.tsx` で実施)

## AC-3: F-L-02 削除フローが動く

- [ ] 各行の「忘れる」ボタンクリックで確認 dialog → 確定で `DELETE` API → 一覧から消える
- [ ] 一括削除: チェックボックスで複数選択 → 「選択を削除」ボタン → 確認 dialog → 確定で連続 DELETE
- [ ] 削除完了で sonner toast 表示 (「N 件の嗜好を忘れました」)
- [ ] 削除中はボタンが disabled + spinner
- [ ] 削除失敗時はエラー toast + 一覧は再フェッチ

## AC-4: 設計書整合性

- [ ] 実装が `docs/design/preference-design.md` の以下と整合
  - §3.1 テーブル列定義 (新規列追加なし)
  - §3.2 key 命名規約 (新規キー追加なし — 25e204a で既追加分のみ)
  - §3.3 source ENUM 使い分け (`manual` への書き換えルール)
  - §5 weight 更新アルゴリズム (5.1 ルール / 5.2 指数減衰 / 5.3 上下限)
  - §6.3 effective_weight → 高/中/低 変換
  - §7.1 Settings ページ操作 (削除 / weight 調整 / 一括削除)
  - §9.1 API エンドポイント表
  - §10 制約 (200 件上限 / RLS 等)
- [ ] 設計書と実装で乖離が出た箇所は **設計書を更新** して整合させる (実装を変えず設計に合わせる場合は理由を 5_final.md に記録)

## AC-5: テスト

- [ ] Vitest unit: `preferences-repo` の全メソッドに対し正常系 + 異常系 (Supabase エラー / 認可エラー)
- [ ] Vitest unit: `decay.ts` の純関数 (effective_weight 計算、boundary case: λ=0, days=0, weight 下限/上限)
- [ ] Vitest component: `PreferencesList` のレンダリング (空状態 / 正常 / エラー)
- [ ] Vitest component: 削除フロー (ボタンクリック → API mock → 一覧更新)
- [ ] `pnpm --dir frontend test` が緑
- [ ] `pnpm --dir frontend lint` が緑 (warning も含めて 0)
- [ ] `pnpm --dir frontend build` が緑 (Server/Client Component の境界が正しいことを担保)

## AC-6: 層責務遵守

- [ ] `frontend/src/app/api/v1/preferences/**/route.ts` は薄い (validate → auth → repo → response)
- [ ] SQL / Supabase クエリは `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` に集約 (Phase 2 planner 決定 P-01 に従い、既存 repo (`projectsRepo.ts` / `workspaceRepo.ts`) と同じ `app/api/v1/<resource>/data/` 配置で統一。旧 AC 記述 `features/preferences/data/preferences-repo.ts` は CXR2P-01 にて修正)
- [ ] 状態遷移 / 複数テーブル整合 / weight 更新ロジック (採用却下イベント駆動) は **書かない** (= Go の責務、別 Phase)
- [ ] `decay.ts` は純関数のみ (副作用なし、テスト容易)

## AC-7: スコープ遵守

- [ ] F-L-01 / F-L-03 / F-L-04 / F-K-02 のコードを **書いていない** (UI ボタン / API endpoint / 型のいずれも追加なし)
- [ ] Go backend (`backend/`) / Python worker (`worker/`) のソース変更が **ゼロ**
- [ ] LLM 経路の「これ忘れて」検出は **書いていない** (Phase 8 集約後の後続パイプライン)

## AC-8: コミット粒度 + gitmoji

- [ ] 1 機能 1 コミット (CRUD API / Settings UI スケルトン / F-L-02 削除フロー / テスト / 設計微修正 を分けて 5〜7 コミット程度)
- [ ] 全コミット message に gitmoji (`✨ feat` / `🧪 test` / `📝 docs` / `♻️ refactor` 等)
- [ ] Conventional Commits 形式 (`feat(preferences): …`)

## AC-9: PR 説明

- [ ] PR 説明文に以下が明示される
  - 嗜好メモリ Phase 9 基盤 + F-L-02 だけを実装した旨
  - F-L-01 / F-L-03 / F-L-04 / F-K-02 が **本 PR ではスコープ外** で、後続パイプライン候補である旨
  - `abb1731` (chore: 整理) と `25e204a` (下調べ docs) が本 PR に含まれるが、それぞれ別作業由来である注記
  - テスト実行結果 (lint / test / build pass)
