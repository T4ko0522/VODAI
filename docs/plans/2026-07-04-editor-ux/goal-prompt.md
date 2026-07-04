# /goal 用プロンプト: エディタ UI/UX 改善

以下をそのまま `/goal` に渡す。

---

`docs/plans/2026-07-04-editor-ux/0_policy.md` のバックログを P1 → P2 → P3 → P4 の順にすべて完了させる。

## ゴール条件

- 0_policy.md の #1〜#16 がすべて「完了」になっている (進捗は同ディレクトリの `progress.md` にチェックリストとして記録・更新する)
- 各項目の受入条件を満たし、`just frontend-lint` と `just frontend-test` が通っている
- 変更した仕様に対応する `docs/` 配下のドキュメントが更新されている

## 反復ごとの手順

1. `docs/plans/2026-07-04-editor-ux/progress.md` を読み、未完了の最優先項目を 1 つ選ぶ (無ければ作成し、#1〜#16 のチェックリストを書く)
2. 該当コードを読み、影響範囲を把握してから最小の設計で実装する。テストが書ける箇所は先にテストを書く (TDD)
3. `just frontend-lint` / `just frontend-test` を実行し、通るまで修正する
4. `.claude/rules/frontend.md` / `.claude/rules/nextjs_backend.md` 準拠を確認する
5. progress.md にチェックを付け、実装内容の 1 行サマリを追記する
6. 項目単位でコミットする (Conventional Commits + 日本語 + gitmoji。git-commit スキルの規約)

## 制約

- 0_policy.md の「対象外」セクションの項目には手を付けない
- `components/ui/*` (shadcn) は直接改造せず Wrapper を作る
- 後方互換のための代替経路は実装しない
- 不明点は推測せず progress.md に TODO として明記して次の項目へ進む
- P2 の #7 (accept/reject) は「決定イベントを嗜好学習へ送る API 呼び出し」まではやらない (フロント内のイベント発火点を作るまで)

## 検証

- UI 変更は該当コンポーネントの Vitest コンポーネントテストで挙動を固定する
- シネマモード (#1) とスナップ切替 (#2) は特に、既存機能のリグレッション (再生・ドラッグ・トリム) が無いことをテストで確認する
