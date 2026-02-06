# Worker (Python) Rules

このディレクトリは Python ワーカーです。
LLM・Whisper・AI パイプライン処理を担当します。

## 適用ルール
以下のファイルを参照してください（ルートからの相対パス）:

- `../.cursor/rules/premise.mdc` - プロジェクト概要
- `../.cursor/rules/coding.mdc` - 共通コーディング規約
- `../.cursor/rules/worker/python-worker.mdc` - Python 固有ルール

## このディレクトリの責務
- LLM による意図理解・要件化・嗜好更新
- Whisper による音声認識
- AI パイプライン処理
- 構造化された結果を返す

## このディレクトリでやらないこと
- Remotion コード生成（→ AI コーディングエージェントに委譲）
- UI 描画（→ frontend）
- ジョブ制御・状態遷移（→ backend）
- DB の直接操作（結果は backend 経由で保存）
