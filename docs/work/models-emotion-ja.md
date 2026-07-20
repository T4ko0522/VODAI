# 引き継ぎ: worker/models/ (感情検出モデル資産)

`worker/models/` 配下の日本語感情検出 (VAD 回帰) モデル群の引き継ぎ資料。
モデルの採用ステータス・env 設定の正は [worker/README.md](../../worker/README.md) の「感情モデルの採用ステータス」章。本資料は**資産の所在と保全・運用手順**に絞る。

## 1. 最重要事項: git 管理されているのは v5 だけ

`.gitignore` が `worker/models/*` を除外し、`!worker/models/emotion-ja-v5/` のみ許可している。
**v5 以外の全モデル (約 6.5GB) はこのマシンのローカルにしか存在しない**。マシン故障・紛失で永久に消える。

| ディレクトリ | サイズ | git 管理 | 実態 |
|---|---|---|---|
| `emotion-ja-v5/` | 1.9GB | ✅ (safetensors は Git LFS) | **production**。`best/` + `stage1/{best,final}/` |
| `emotion-ja-v3/` | 1.3GB | ❌ ローカルのみ | archived。`best/` + `final/` + `vac_eval.json` |
| `emotion-ja-v2/` | 1.3GB | ❌ ローカルのみ | archived |
| `emotion-ja-v1/` | 1.3GB | ❌ ローカルのみ | archived。**`emotion-ja/` と内容完全一致 (重複)** |
| `emotion-ja/` | 1.3GB | ❌ ローカルのみ | v1 と同一内容。registry の `v1` エントリはこちら (`emotion-ja/best`) を指す |
| `backup/emotion-ja-v3-20260423/` | 1.3GB | ❌ ローカルのみ | v3 の 2026-04-23 時点スナップショット |

### 実体と記載の食い違い (後任は要確認)

- **v4 がディスク上に存在しない**。`worker/README.md` と `model_registry.py` には archived として記載 (unseen-speaker CCC 0.7561) があるが、`worker/models/emotion-ja-v4/` は無い。どこかに退避済みか、消失したかは前任者に確認すること。
- `emotion-ja/` と `emotion-ja-v1/` は `diff -rq` で完全一致。片方は整理候補 (削除するなら registry が参照する `emotion-ja/` を残す方が安全)。

### 推奨アクション

1. v1〜v3 / backup を外部 (HuggingFace private repo、S3/MinIO、外付けストレージ等) へ退避する
2. v4 の所在を確認し、見つかれば同様に退避する
3. 退避先をこの資料に追記する

## 2. コードからの参照経路

| 参照元 | 役割 |
|---|---|
| [worker/src/infra/emotion/constants.py](../../worker/src/infra/emotion/constants.py) の `DEFAULT_EMOTION_MODEL` | production 既定値 (`worker/models/emotion-ja-v5` の絶対パス)。**昇格時はここ 1 箇所を更新** |
| env `EMOTION_MODEL` | 既定値の上書き。ローカルパスまたは HF Hub repo id |
| [worker/training/emotion/model_registry.py](../../worker/training/emotion/model_registry.py) の `EMOTION_MODELS` | 全バージョンの列挙 (**リポジトリ内で唯一の一覧**)。評価・可視化スクリプトはここを参照 |

モデルがローカルに無い環境では `EMOTION_MODEL=audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim` (FT のベースモデル) にフォールバックできる (精度は劣る)。

## 3. Git LFS 運用 (v5)

- `.gitattributes`: `worker/models/emotion-ja-v5/**/*.safetensors` を LFS 追跡 (safetensors 3 ファイルのみ。json 類は通常 git)
- clone 直後は `git lfs pull` が必要 (ポインタファイルのままだとモデルロードで失敗する)
- **この開発環境 (NixOS) 固有の注意**: グローバル `core.hooksPath` が read-only の Nix 管理ディレクトリを指すため `git lfs install` が失敗する。vodai では `git config --local core.hooksPath .git/hooks` + `git lfs install --local` で解決済み。`.git/hooks/prepare-commit-msg` はグローバル gitmoji フックへ exec するラッパー、`post-merge` は LFS 処理後にグローバルフックを呼ぶ。**別マシンで clone した場合はこの構成を再現する必要がある** (通常の Linux/macOS なら素の `git lfs install` で足りる)
- `stage1/best/` と `stage1/final/` の safetensors は同一 oid (LFS 上は 1 実体)

## 4. 新バージョンを昇格する手順

1. `worker/training/emotion/finetune.py` で学習 (データ準備は同ディレクトリの `prepare_*.py` → `merge_datasets.py` → `split_datasets.py`)
2. `worker/scripts/eval_vac.py` / `eval_jvnv.py` で評価 (speaker-disjoint holdout で。v3 の教訓: リーク込み CCC は当てにならない)
3. `worker/models/emotion-ja-vN/` に配置
4. git 管理に入れる場合:
   - `.gitignore` に `!worker/models/emotion-ja-vN/` を追加
   - `.gitattributes` に `worker/models/emotion-ja-vN/**/*.safetensors filter=lfs diff=lfs merge=lfs -text` を追加
5. `src/infra/emotion/constants.py` の `DEFAULT_EMOTION_MODEL` を更新
6. `model_registry.py` の `EMOTION_MODELS` に新エントリを追加、旧 production を `archived` へ
7. `worker/README.md` の採用ステータス表を更新
8. 旧バージョンの退避方針を決める (§1 参照)

## 5. 学習パイプラインの所在

| 場所 | 内容 |
|---|---|
| `worker/training/emotion/` | FT 本体 (`finetune.py`)、データセット準備 (`prepare_{vac,jvnv,jsut,dusha,escorpus,quechua,reazonspeech}.py`)、統合・分割、AVD マッピング |
| `worker/scripts/` | 評価 (`eval_vac.py`, `eval_jvnv.py`)、可視化 (`emotion_subtitle.py`, `highlight_subtitle.py`) |
| `worker/models/*/training_history.json` | 各バージョンの学習履歴 (git 管理外のものはモデルと運命共同体) |

学習データセット自体はリポジトリに含まれない。再学習するには各 `prepare_*.py` が前提とするデータセットの再取得が必要 (入手元はスクリプト内コメント参照)。
