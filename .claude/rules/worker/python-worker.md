- **原則**
    worker/.flake8 に準拠したコードのみ生成する。
    ASR + 話者分離（Voxtral） / 感情検出（wav2vec2） / シーン検出（scenedetect） / LLM対話（意図抽出・嗜好更新）が責務
    DBやUI都合の整合性は持たない（必要なデータは "入力" として渡される前提）
    LLM出力・中間結果・最終結果は 必ず構造化（JSON相当）
    情報不足は need_more_info などの明示的状態で返す
    ハードコードで誤魔化さない

- **依存方向**
    domain（型・概念） → usecase（手順） → infra（外部I/O）
    下位層が上位層を import しない

- **型とデータ**
    dataclass / TypedDict / Pydantic 等で 入力・出力を固定
    dict ベタ書き禁止
    出力は必ず JSON 互換（datetime や bytes を直で入れない）
    snake_case を原則（Go/TS 側との取り決めがあるならそれに従う）

- **LLM制御ルール**
    Python の LLM は 意図理解 / 要件化 / 嗜好更新
    コード生成は コード生成 LLM（CodeLlama）に委譲
    Python から Remotion コードを直接生成しない
    LLM結果は unknown として受け取り、必ず schema validate
    validate 失敗は"自動リトライ（短い再プロンプト）、それでもダメなら failed として返す（握りつぶし禁止）"
    直書き禁止（差分レビュー不能になる）
    prompts/ 配下に集約し、変数注入のみ許可

- **音声・映像解析ルール**
    ASR は Voxtral（faster-whisper / whisperx を置き換え済み）
    感情検出は audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim（日本語 FT）
    大容量ファイルをメモリに載せない
    一時ファイルは明確なディレクトリに置き、必ず後始末
    出力は時間情報付きのセグメント配列（単一文字列禁止）
    分析結果は MinIO に JSON 保存（DB テーブルは作らない）

- **ジョブ実行ワーカー規則**
    すべてのジョブは job_id を受け取り、結果保存/再実行で壊れない設計
    "同じ入力で何回走っても同じ結果 or 世代管理" を守る
    外部API（LLM/Storage/Redis）の失敗は 指数バックオフ
    恒久失敗（バリデーション/入力不正）は即 failed（リトライしない）
    外部I/O は必ず timeout を設定、無限待機禁止

- **エラー処理・ログ**
    例外は握りつぶさない。例外はカテゴリ分けして上位へ返す
    ログには必ず以下の情報を含めてください。"job_id","project_id（ある場合）", "user_id（ある場合）", "step（どの処理段階か）", "経過時間（duration）"
    以下のデータをログに含めることを禁止する。"APIキー、署名URL、Authorization、Cookie、音声/動画の生データ、LLM の全文ログは原則禁止（必要ならサンプリング/マスク）"

- **設定・環境変数**
    設定値は環境変数 or 設定ファイルに集約
    直書き禁止
    起動時に「必須設定が足りない」場合は即エラーで落とす

- **並列・性能**
    正しさ優先
    並列化は "ジョブ単位" を基本（スレッド乱用禁止）
    GPU 使用が前提の処理は、GPU 不在時に 明確に失敗させる

- **セキュリティ**
    外部入力（ユーザー指示、ファイルメタ、LLM結果）は必ず検証
    パスは join で組み、../ を許可しない
    コマンド実行（shell=True 等）は原則禁止

- **コード生成ルール**
    Python で Remotion コードを生成しない
    返り値は必ず構造化 + validate
    変更差分を読んだ上で「どの層（domain/usecase/infra）に置くか」を先に決める
    例外対応やリトライは "理由" を残す（隠蔽しない）
