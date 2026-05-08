- **原則**
    frontend/eslint.config.mjs に準拠したコードのみ生成する。
    以下の行為を禁止する。"状態遷移ロジック（例：RenderJob の queued→running の判断）、リトライ/優先度/DLQ 等のジョブ制御、複数テーブルまたぐ複雑な整合性をここで担保する"

- **対象範囲**
    役割: CRUD / 認証 / 署名URL / DBメタデータ操作
    非対象: ジョブ制御、状態遷移、AIパイプライン、動画レンダ制御（→ Go/Python）

- **Next.js Backend は「CRUD」だけ**
    DBの Create/Read/Update/Delete
    Supabase Auth/OAuth/Session まわり
    Storage（MinIO）への 署名URL発行（または委譲）
    画面表示に必要な メタデータ整形（薄い変換）

- **API設計ルール**
    ルート構成は app/api/v1/**/route.ts を基本とする。
    1ルートは 1リソース/1用途に絞る
    GET/POST/PATCH/DELETE の意味を守る

- **入出力は必ず型で固定**
    Request body / query / params は 必ずスキーマで検証
    型があるからOK は禁止（実入力はunknown）
    入力: schema parse（例: zod等。採用ライブラリは後で言語別設定で決めてもOK）
    出力: response DTO を定義して返す（DBの生データをそのまま返さない）

- **認証・認可**
    認証が必要な API は 必ずサーバー側でセッションを確認
    DBは RLS を前提（ユーザー分離）
    追加で必要なら、サーバー側で userId と対象リソースの所有関係を確認

- **DBアクセス層を分離**
    route.ts 内に SQL/クエリを散らさない
    data/ に集約し、Route は薄く保つ

- **トランザクションが必要な複雑処理はしない**
    Next.js Backend で整合性の要を作らない
    複雑な一貫性が要る処理は Go 側の責務へ

- **Storage規約**
    アップロード/ダウンロード は 署名URL方式を原則とする
    キー命名は設計書の規約に従う

- **エラーハンドリング**
    成功/失敗でフォーマットを固定
    エラー文字列だけ返す を禁止

- **ログ**
    重要処理（作成/更新/削除、署名URL発行）はログを残す
    ログには必ず相関ID（requestId など）と userId（可能なら）を含める

- **パフォーマンス・運用**
    N+1 を作らない（必要なら join 相当の取得戦略を検討）
    大きな一覧は必ずページング（limit/offset）
    レート制限が必要なエンドポイントはここでは扱わない（Go側で制御）

- **コード生成ルール**
    変更対象の差分を読んでから提案する
    まず「これは CRUD か？」を判定し、CRUDでなければ Go/Python へ寄せる提案を出す
    ルートは薄く、validate → auth → repo → response の形を崩さない
    例外が必要なら "なぜ例外か" を明記する（放置禁止）

- **外部リファレンスの参照**
    Supabase へのすべての処理は、必ず公式 JavaScript リファレンスを正とする。https://supabase.com/docs/reference/javascript を正とする。
    アルゴリズム的処理（並び替え、探索、変換、最適化など）を記述する場合は、必ず https://github.com/trekhleb/javascript-algorithms を参照元として扱うこと。
