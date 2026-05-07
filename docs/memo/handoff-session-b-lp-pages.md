# セッション B 引継ぎ — LP ページ追加 (issue #22)

作成日: 2026-05-07

## 状況
2 つの Claude Code セッションを並行運用中。**提案 A (層で分割)** で合意し、ファイル衝突しないようにタスクを分けて進める。

| セッション | 担当 | 触る領域 |
|---|---|---|
| A (もう一方のセッション) | **#14 Go: Supabase JWT 検証ミドルウェア** | `backend/internal/**` |
| **B (このセッション)** | **#22 About / Features / Price ページ** | `frontend/src/app/(public)/**`, 関連 LP コンポーネントのみ |

A と B はディレクトリが完全に分離するためファイル衝突は発生しない想定。

## あなたのゴール (#22)
- `https://github.com/t4ko0522/vodai/issues/22`
- About / Features / Price の 3 ページを新規追加する。
- 既存 LP (`frontend/src/app/(public)/landing/page.tsx`) と同じ `(public)` route group に並べ、共通 `PublicHeader` / `Footer` を使い回す。
- 文章はプロダクト設計 (`docs/design/product-design.md`) を正とし、過剰な装飾より骨格を優先する。
- 認証不要のページなので Server Component をデフォルトにし、`"use client"` は本当に必要なところだけ。

## 配置場所（提案）
```
frontend/src/app/(public)/
├── about/page.tsx
├── features/page.tsx
└── price/page.tsx
```
既存 `landing/page.tsx` の構造（`<PublicHeader />` + `<main>` + `<Footer />` を Footer は layout 側で付与）を踏襲。

## 触ってよい範囲
- `frontend/src/app/(public)/about/`, `features/`, `price/`
- 必要なら LP 専用コンポーネントを `frontend/src/app/(public)/_components/` 配下に新設してよい
- `frontend/src/components/PublicHeader.tsx` のリンク追加（ヘッダー nav に About / Features / Price への導線を足す）
- 関連する型・スキーマがあれば `frontend/src/app/api/v1/**` の **読み取りのみ**

## 触ってはいけない範囲（セッション A と衝突する）
- `backend/**` 全体（A が JWT ミドルウェアで触っている）
- `worker/**` 全体
- `frontend/src/features/editor/**` の chat / workspace / projects
- `frontend/src/features/projects/**`
- `frontend/src/app/api/v1/**` の **新規追加・編集**

## 開発ルール（必読）
- リポジトリ全体ルール: `.claude/rules/coding.md` / `.claude/rules/premise.md`
- フロント特化: `.claude/rules/frontend/react-frontend.md` — **Server Component デフォルト**、`"use client"` 最小、shadcn/ui の uiコンポーネントは改造禁止、UI は大きめ (`text-base` 優先)
- ユーザー global: 「TDD で開発」「pnpm 直接呼び出し可」「コミット日本語＋Conventional Commits、gitmoji は自動付与なので付けない」
- 1 機能・1 修正で 1 コミット (例: About / Features / Price で 3 コミットに分けてもよい)

## 並行作業中の運用
1. **着手前に必ず `git pull --rebase`** — A 側の push を取り込んでから始める
2. **小さくコミットして頻繁に push** — マージ事故予防
3. master 直 push 前に `pnpm test`, `pnpm lint` が通ることを確認
4. 完了後に issue #22 を実装ファイル参照付きでクローズ
5. 進捗で迷ったらこのメモを更新して引き継ぐ

## 状況把握用コマンド
```bash
gh issue view 22                                        # 要件確認
ls frontend/src/app/\(public\)/                        # 既存 LP 配置
cat frontend/src/app/\(public\)/landing/page.tsx       # 構造参考
cat frontend/src/components/PublicHeader.tsx           # ヘッダー nav の追加箇所
cat docs/design/product-design.md                      # 文言・機能の正本
```

## セッション A 側の進捗（参考）
直近の HEAD: `d929497 fix(backend): renderworker の MinIO Region を env で上書き可能にする`

A はこのあと:
- `backend/internal/auth/`, `backend/internal/middleware/` 周辺を新規作成しつつ #14 を進める
- 既存の SERVICE_TOKEN 認証は残し、Supabase JWT 検証を追加する形で着手予定

B 側は backend を読み取るだけにとどめ、API 仕様変更が必要になりそうなら一旦止めて A に確認する。
