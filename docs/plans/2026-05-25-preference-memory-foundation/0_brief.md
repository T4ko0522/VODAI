# 0. Brief — 嗜好メモリ Phase 9 基盤 + F-L-02 着手

## ユーザー要求 (原文)

> 嗜好メモリについて下調べしたものをもとにそれらを実装してｐｒを作成してほしい (チームを活用して実装してもかまわないよ)

## 要約

`docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` で策定された 53 機能のうち、**嗜好メモリ (Phase 9) 関連** に絞って実装に着手する。事前依存調査の結果、DB スキーマ (`preference_profiles` テーブル / `chat_messages.metadata` 列) は migration 00009, 00019 で先行整備されているが、**アプリケーション層 (backend / frontend) は完全に未着手** であることが判明した。

そのため、本パイプラインでは「嗜好メモリ運用の最小基盤」を整え、その上に **F-L-02「これ忘れて」** だけを乗せて 1 PR にまとめる。F-L-01 (並び替え) / F-L-03 (インジケータ) / F-L-04 (自動ドラフト) / F-K-02 (やり直し+暗黙却下) は **本 PR ではスコープ外**。それぞれ後続 `/team` パイプラインで実装する。

## 成果物

- **本タスクの成果物は実装コード + ドキュメント**。
- 設計書 (`docs/design/preference-design.md`) は 25e204a で「下調べ」として既に更新済み。本パイプラインでの追加更新は最小限 (実装と乖離した箇所のみ修正)。
- 新規 PR: `feat/preference-memory-foundation` → `origin/master` (`abb1731` / `25e204a` 含む)

## スコープ (in scope)

### A. preference CRUD API 基盤 (frontend Next.js API Routes)

`.claude/rules/nextjs_backend.md` に従い **CRUD のみ**。Go backend には今回触らない (バッチ抽出・LLM 注入・weight 更新は別 Phase)。

| エンドポイント | 用途 |
|----|----|
| `GET /api/v1/preferences` | 嗜好一覧 (effective_weight 計算後、カテゴリ別グループ化) |
| `PATCH /api/v1/preferences/:id` | weight / title / content 手動更新 (source を `manual` に書き換え) |
| `DELETE /api/v1/preferences/:id` | 論理削除 (is_deleted = true、deleted_at セット) |

- 入力検証は Zod、出力は DTO 型で固定
- RLS が効くので Supabase クライアント直叩き
- DB アクセス層は `frontend/src/features/preferences/data/preferences-repo.ts` に集約 (route から SQL を散らさない)

### B. Settings UI スケルトン (frontend)

| パス | 役割 |
|----|----|
| `/settings/preferences` (新規 page) | カテゴリ別アコーディオン一覧 + 各嗜好の削除 / weight スライダー |
| `frontend/src/features/preferences/components/*` | Presentational + Container 分離 |

- Server Component をデフォルト、フォーム/スライダー部分のみ `"use client"`
- shadcn/ui の `Accordion` / `Slider` / `Badge` / `Button` を流用 (改造禁止)

### C. F-L-02「これ忘れて」frontend スコープ

| 機能 | 実装範囲 |
|----|----|
| Settings 一覧の各行に「忘れる」ボタン (削除アイコン) | `DELETE /api/v1/preferences/:id` を叩く |
| 一括削除 | チェックボックス選択 + 一括削除ボタン |
| 削除完了 toast / 楽観的更新 | shadcn `sonner` or `toast` |

LLM 経路 (チャットで「〜を忘れて」と書いたら検出して削除) は **本 PR ではスコープ外**。Phase 8 LLM チャット側の集約処理が必要なため、F-K-02 と同じ後続パイプラインに送る。

### D. テスト

- Vitest unit: `preferences-repo` の `getAll` / `update` / `softDelete` (Supabase クライアントを mock)
- Vitest component: `PreferencesList` の削除フロー (MSW で API mock)
- Playwright E2E: 本 PR では追加しない (M3 でまとめて整備)

## 非スコープ (out of scope)

- F-L-01 (嗜好順プリセット並び替え)
- F-L-03 (嗜好インジケータ — エディタ内表示)
- F-L-04 (嗜好から自動ドラフト生成 — Phase 8 LLM 集約後)
- F-K-02 (やり直し + 暗黙却下学習 — Phase 8 + Go backend の更新)
- Go backend に preference 抽出 / 注入 / weight 更新ロジックを追加すること
- LLM 経路の削除意図検出 (チャットから「〜を忘れて」)
- `subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal` の **適用ロジック** (キー定義だけは 25e204a で済んでおり、本 PR では描画/編集側に結線しない)
- preference の **新規作成 UI** (Settings からの手動 INSERT) — MVP は LLM バッチ抽出経由を想定。手動 INSERT は別 PR で検討

## 制約 / 前提

- **設計の正本**: `docs/design/preference-design.md` (25e204a 反映済)。本 PR 内で乖離が見つかれば設計書を更新する。
- **層責務**: API Routes は CRUD のみ。weight 計算 / 指数減衰 / バッチ抽出は将来 Go へ移す前提。今回は decay も含めて TypeScript で書くが、ロジックは `frontend/src/features/preferences/lib/decay.ts` に **純関数として分離** し、後で Go に移植しやすくする。
- **DB**: 既存の `preference_profiles` テーブル (migration 00009) を変更しない。新規キー (`subtitle.style` 等) は value 内に格納され、テーブル変更不要。
- **認証**: 全ルート Supabase auth セッション必須。RLS 前提で `user_id` 直接フィルタは不要 (二重防御で `userId === session.user.id` の整合チェックは入れる)。
- **テストは TDD**: Red (失敗) → Green (実装) → Refactor。
- **Linter**:
  - frontend: `pnpm --dir frontend lint` を完走させる (`feedback_run-lint.md`)
  - backend Go: 今回は変更しないので CI skip 想定
- **コミット規約**: `feedback_granular-commits.md` + `feedback_gitmoji.md` に従う (1 機能 1 コミット + gitmoji)。

## 受入条件への参照

`0_acceptance.md` を参照。

## 関連ドキュメント

- `docs/design/preference-design.md` — 嗜好メモリ設計 (正本、25e204a 反映済)
- `docs/design/chat-design.md` — チャット / AI パイプライン設計 (F-K-02 で参照予定)
- `docs/implementation/implementation-order.md` — 嗜好メモリは Phase 9 / v1.0 マイルストーン
- `docs/plans/2026-05-18-video-editing-features-proposal/3_proposal.md` — 53 機能カタログ
- `docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md` — F-L-* / F-K-02 機能カード
- `.claude/rules/nextjs_backend.md` — Next.js API Routes は CRUD のみ
- `.claude/rules/frontend.md` — Server Component デフォルト、shadcn/ui ベンダ運用
- `CLAUDE.md` — プロジェクト全体規約
