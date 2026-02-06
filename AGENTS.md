# Codex / OpenAI Agent Rules

このプロジェクトのルールは `.cursor/rules/` に定義されています。
コード生成・編集時は以下のファイルを必ず参照してください。

## 共通ルール（常に適用）
- `.cursor/rules/premise.mdc` - プロジェクト概要・構成・言語
- `.cursor/rules/coding.mdc` - 変更原則・アーキテクチャ・エラー処理・セキュリティ

## 言語・レイヤー別ルール（該当ファイル編集時に適用）
- `.cursor/rules/frontend/react-frontend.mdc` - React UI コンポーネント（.tsx, .jsx）
- `.cursor/rules/backend/typescript-backend.mdc` - Next.js API Routes（app/api/**/*.ts）
- `.cursor/rules/backend/go-backend.mdc` - Go バックエンド（.go）
- `.cursor/rules/worker/python-worker.mdc` - Python ワーカー（.py）

## ルール編集について
ルールの追加・変更は `.cursor/rules/` 内のファイルで行ってください。
このファイル（AGENTS.md）は参照指示のみを記述し、ルール本体は記述しません。
