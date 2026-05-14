# 2_plan.codex review

## 環境
- Codex CLI バージョン: codex-cli 0.130.0
- モデル: gpt-5.5 (要求モデル `gpt-5-codex` は ChatGPT アカウントでは未サポートのため代替)
- 実行日時: 2026-05-14

## サマリ
- **総合評価: Approve with concerns**
- BLOCKER: 0 件 / MUST: 5 件 / NICE: 4 件
- 主要な懸念:
  1. M1 に P0 7 件は個人開発 2 週間として過密。SSE 系と H-R3 は `worker/main.go` の競合があり同時進行しにくい。
  2. T-01 → T-05 の順序が危険。chunk publish を `main.go` に先に実装してから usecase 抽出すると手戻りが生じやすい。
  3. Remotion コード生成パイプラインの安全境界・検証・実行基盤が M3/T-29 に後回しされており、MVP γ の前提として弱い。

---

## Codex 所見

### 1. マイルストーン分割

M1 / M2 / M3 の方向性は妥当。SSE 完成、責務分離、CI 強化を先に置き、Preference Memory をその後に回す判断は自然。

ただし M1 は詰め込みすぎ。T-01〜T-03 の SSE 完成だけで、worker / backend / frontend / E2E にまたがる M〜L 相当の横断作業。そこに H-R3 と CI 追加まで入れると、2 週間で「完了条件まで満たす」計画としては楽観的。

M1 は以下のように分ける方が現実的:

- M1a: CI 最低限 + H-R4 + SSE 契約確定 + chunk publish
- M1b: frontend SSE 切替 + 最小 E2E
- M1c: H-R3 本格抽出

### 2. 依存関係

SSE の大枠順序 `worker chunk publish → Go bridge → frontend SSE` は妥当。

一方で、T-01 → T-05 は再考すべき。T-01 が `cmd/worker/main.go` に実装され、その後 T-05 で usecase 抽出されると、直近で書いた streaming 実装を移動することになる。より良い順序は:

1. T-04 H-R4
2. T-01a SSE event contract / Redis channel / payload schema 固定
3. T-05 のうち chat executor だけ先行抽出
4. T-01b 抽出先に chunk publish 実装
5. T-02 / T-03

また、T-02 の「Last-Event-ID 相当」は Redis Pub/Sub 単体では再送できない。再接続で欠落補完が必要なら Redis Streams、DB 保存済み final payload、または message snapshot API が必要。ここは設計判断が必要。

### 3. 優先度判定

P0 7 件は多すぎる。P0 は「これをやらないと次の価値検証に進めない」に絞るべき。

P0 候補は以下まで絞るのが妥当:

- T-06 backend `go test`
- T-07 worker `pytest`
- T-04 H-R4
- T-01/T-02/T-03 のうち、まずは SSE 契約確定 + 最小 streaming 完成

T-05 H-R3 は重要だが、P0 というより **P1 high**。SSE 実装と競合するため、M1 完了条件に「main.go 300 行以下」まで入れるのは重い。

### 4. 見落とし

大半は拾えている。特に CI、OpenAPI、usage/audit、metrics、backup、Docker E2E まで入っている点は良い。

不足気味なのは以下:

- **MUST**: Remotion 生成コードの安全検証、sandbox、preset 制限、依存パッケージ制限、実行タイムアウト、ファイルアクセス境界が独立タスクとして必要。
- **MUST**: SSE event contract の明文化。event type、id、retry、final/error payload、再接続時の補完方針が必要。
- **NICE**: feature flag / rollout plan。ポーリングから SSE へ一気に切り替えるより、fallback を明示した方が安全。
- **NICE**: secret / env var 管理の棚卸し。LLM、ASR、Supabase、MinIO、Redis 周辺の漏れ検知やローテーション方針。
- **NICE**: DB migration / seed / rollback 手順。Preference Memory や usage/audit を進める前にあると安心。

### 5. 責務分離の遵守

概ね守れている。Next.js の `/preferences` は CRUD プロキシに限定されており、状態遷移を Go、AI パイプラインを Python に置く方針とも整合している。

注意点は T-10。Preference の prompt injection を Go が担うのか、Python worker が最終プロンプトを組むのかを明確にした方がよい。AI パイプラインの責務が Python なら、Go は preference の取得と job payload への付与までに留める方がきれい。

### 6. 規模見積もり

いくつか楽観的:

- T-01: M は妥当だが、streaming LLM client の実態次第で L。
- T-03: M は妥当。ただし再接続、fallback、UI 状態復元込みなら L 寄り。
- T-05: M〜1 週は楽観的。テスト追加込みなら L と見た方が安全。
- T-08: M は妥当だが、CI 安定化まで含めると M+。
- T-13: L は妥当。
- T-15: M はやや楽観的。metrics 設計、middleware、worker、保護付き `/metrics` まで入れるなら M+。
- T-30: Status ページに Prometheus / queue depth 表示まで含めるなら M ではなく L 寄り。

### 7. トレードオフ判断ポイント

User Gate の論点は良いが、意思決定に必要な選択肢がまだ少し抽象的。

追加するとよい判断ポイント:

- SSE 再接続を「best effort」にするか「欠落なし」にするか (Redis Streams vs Pub/Sub の選択)
- H-R3 を SSE 前に一部先行するか、SSE 後にまとめてやるか
- Remotion 生成コードをいつから実行可能にするか、その安全境界を MVP 前に固定するか
- Phase 9 を自動抽出から始めるか、まず手動 Preference CRUD から始めるか
- 本番デプロイ前に必須とする運用要件の線引き: backup / audit / metrics / rate limit / legal pages

なお、タスク要件では「User Gate で確認すべき 6 件」と明記されているが、計画本文は 5 件となっている。件数の齟齬あり。

### 8. タスク粒度

全体としてロードマップ粒度は良いが、コミット単位としては粗いタスクがいくつかある。

分割推奨:

- T-01: event contract / Redis publish interface / LLM chunk publish / final payload compatibility / tests
- T-03: SSE client / UI state integration / reload reconnect / fallback / tests
- T-05: dispatcher 抽出 / codegen executor 抽出 / chat executor 抽出 / expired chat reaper 抽出 / tests
- T-15: HTTP metrics / job metrics / LLM metrics / auth failure metrics / protected endpoint
- T-16: usage_events と audit_logs は別タスクに分ける
- T-18: rate limit store 抽象化 / Redis 実装 / endpoint 適用 / tests

## BLOCKER (あれば)

なし。ロードマップとして致命的な欠落はありません。

## 推奨修正

**MUST:**
- M1 の P0 を 3〜4 件に絞り、H-R3 は P1 high または M1c に分離する。
- T-01 と T-05 の順序を再設計し、SSE event contract と chat executor 抽出を先に置く。
- SSE 再接続方針を明記する。Redis Pub/Sub のみでは欠落補完できない点を計画に反映する。
- Remotion 生成コードの安全境界を独立タスク化し、M2 以前に上げる。
- T-10 の責務を明確化する。Go は preference 取得、Python は prompt assembly など境界を固定する。

**NICE:**
- SSE 切替に feature flag / fallback plan を追加する。
- usage_events と audit_logs を別タスク化する。
- secrets/env 管理、DB migration rollback、deploy readiness checklist を追加する。
- 各 M タスクをコミット単位のサブタスクに分割する。

## 良い点

- `1_explore.md` のギャップをかなり広く拾えており、機能・品質・観測性・運用が偏っていない。
- 「Next.js は CRUD、状態遷移は Go、AI は Python」の責務分離をおおむね守れている。
- やらない場合のリスクが各タスクにあり、優先度判断の材料になる。
- DAG があるため、直列部分と並列可能部分を読み取りやすい。
- Phase 10/11 を将来検討に置いた判断は、個人開発の制約を踏まえると妥当。

## 補足

- 実行したコマンド: `codex exec --model gpt-5.5 --sandbox read-only --skip-git-repo-check --output-last-message <raw_file> -`
- 使用モデル: gpt-5.5 (codex-cli 0.130.0 / ChatGPT アカウント)
- 要求モデル `gpt-5-codex` は現環境 (ChatGPT アカウント) では未サポート。API キー方式の OpenAI API アカウントでのみ利用可能。
