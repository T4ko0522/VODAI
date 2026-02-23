- **原則**
    backend/.golangci.yaml に準拠したコードのみ生成する。
    迷ったら「linterが何を怒るか」を優先して設計する。
    //nolint は最終手段（理由必須、スコープ最小）

- **パッケージ設計**
    main は組み立てのみ
    ビジネスロジックは internal/ 配下に閉じる
    pkg/ は外部公開が本当に必要なものだけ（基本は internal/）

- **コンテキスト規約**
    context.Context を struct に保持しない（フィールドにしない）
    context.Context は 関数の第1引数で受け渡し
    context.Background() は エントリポイントのみ（main/テストの初期化）

- **エラー処理規則**
    err != nil の分岐があるのに nil を返さない（nilerr 対策）
    ラップする時は「何をして失敗したか」が分かる文言にする
    errors.Is / errors.As 前提でラップする

- **リソースクローズ規約**
    http.Get/Do の resp.Body は必ず close
    close のタイミングは 取得直後に defer
    io.ReadAll 前に close を忘れない

- **型変換**
    不要な型変換はしない

- **printf / host:port 規約**
    fmt.Sprintf("%s:%d", host, port) のような host:port 連結は避ける

- **//nolint 規約**
    //nolint を使う場合は必ず Comment Anchorを記述、対象 linter 名を明記、理由コメントを同じ行 or 直上に書く、スコープは 1 行に限定（ブロック nolint を避ける）

- **テスト規約**
    time.Sleep 依存の flaky テストは禁止

- **コード生成ルール**
    生成前に「この変更が引っかかる linter」を想定し、回避する形で書く
    HTTP・ファイル・DB など close/ctx/err は必ずテンプレ化して漏れを防ぐ
    例外的な実装（nolint/非推奨/危険なI/O）は、理由と影響範囲を必ず残す
