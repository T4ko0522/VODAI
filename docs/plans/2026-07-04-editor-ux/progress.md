# 進捗チェックリスト

0_policy.md のバックログ対応状況。完了時にチェックし、1 行サマリを追記する。

## 実装後の方針変更 (2026-07-05)

ユーザー判断により以下を変更した:

- **#1 プレビュー内トランスポートバーは撤去** — タイムラインツールバーの再生コントロールに一本化。トランスポートバーにあったフルスクリーン (#11) と再生速度 (#12) はタイムラインツールバー中央へ移設 (フルスクリーン制御は `use-preview-fullscreen.ts` に分離)
- **#6/#7 提案 diff プレビュー + accept/reject は廃止** — codegen 成果物は projectId 一致確認の上で即時適用し、explanation を assistant メッセージとして表示。適用前へ戻る手段は #8 の巻き戻し (snapshot 復元) が担う
- **#10 トラックヘッダ列 (Track 1/2/3 表示) は撤去** — タイムライン左端の固定列を導入前の表示に戻した。track mute/lock の UI 入口も同時に無くなる (状態は保存データとロックガードに残る。UI 入口が再度必要になったらコンテキストメニュー等で再導入)
- **クリップ内音量スライダーを固定幅 + 可視域追従に変更** — クリップ全幅に引き伸ばす方式はズームイン時にハンドルが画面外へ出て操作不能だったため、160px 固定幅にして viewport 左端へクランプする方式にした

## P1

- [x] #1 プレビュー内トランスポート — PreviewPlayer 内に再生/一時停止、1フレーム移動、先頭/末尾ジャンプ、現在/全体 timecode 表示を追加し、シネマモード中も PlayerRef 経由で操作可能にした（→ その後撤去。上記「実装後の方針変更」参照）
- [x] #2 スナップ設定 UI — 磁石トグル + DropdownMenu (スナップ対象チェック / グリッド間隔ラジオ) をツールバー右側に配線。use-timeline-snap の未使用 showSnapMenu 状態は撤去
- [x] #3 Zoom to Fit の本実装 — getZoomToFit ユーティリティ (viewportWidth / maxClipEnd、ZOOM_CONFIGS min/max クランプ) を追加し、責務を timeline.tsx へ移動。適用後 scrollLeft を 0 に戻す
- [x] #4 問題バッジの実数化 — hasErrors: boolean を errorCount: number に置換 (buildError 由来)。0 件時はバッジ非表示
- [x] #5 デッドコード撤去 — レンダープレビュー UI と関連 props/型を toolbar/timeline から削除。マーカー dblclick は timeline-markers 内部で既にラベル編集 UI が配線済みだったため冗長な onMarkerDoubleClick prop を削除

## P2

- [x] #6 提案 diff プレビュー — 実装後に廃止し即時適用へ変更（上記「実装後の方針変更」参照）
- [x] #7 accept / reject UI — 実装後に廃止。適用イベントは editor.chat.code_applied として logEditorEvent で記録
- [x] #8 コードのロールバック — user メッセージ送信時に workspace/timeline snapshot を対で保持し、巻き戻し時に workspace 復元後 timeline 復元 + 再同期するようにした
- [x] #9 チャット履歴の復元 — mount 時に最新 conversation の completed user/assistant メッセージを復元し、以後の送信で同じ conversation_id を再利用するようにした

## P3

- [x] #10 トラックヘッダ列 — タイムライン左端に固定ヘッダ列を追加し、既存 Track.isMuted/isLocked を UI 配線。mute はプレビュー音声、lock はドラッグ/トリム/選択/追加/削除系操作の入口で抑止
- [x] #11 フルスクリーン — プレビュー領域の requestFullscreen / exitFullscreen トグルを実装し、fullscreenchange 購読で表示を同期（配置はタイムラインツールバーへ移設済み）
- [x] #12 再生速度変更 — 0.25x / 0.5x / 1x / 1.5x / 2x の DropdownMenu を追加し、Remotion Player の playbackRate prop に反映（配置はタイムラインツールバーへ移設済み）
- [x] #13 マーカー永続化 — markers を `src/timeline-data.ts` に含め、既存 workspace 自動保存/復元経路に相乗りしてプロジェクト単位で永続化

## P4

- [x] #14 カラートークン統一 — editor 配下の neutral/blue 直値 Tailwind クラスを既存 editor CSS 変数トークンへ置換し、新規トークン追加なしで統一
- [x] #15 タイポスケール定義 — editor 配下の text-[10px] / text-[11px] を text-xs へ寄せ、frontend 規約に text-base/text-sm/text-xs の使い分けを追記
- [x] #16 クリップ色の一重定義 — クリップ色を CLIP_COLOR_TOKENS 起点にし、Tailwind class と bar hex を同じトークンから導出

## TODO / 未決事項

- #7: 嗜好学習 API の I/F 未確定のため logEditorEvent 発火まで (accept/reject 廃止後は editor.chat.code_applied と #8 巻き戻しイベントが嗜好シグナル候補)
- #8: リロードを跨ぐロールバック (スナップショット永続化) は未対応
- #9: pending/streaming への SSE 再接続は未対応
- #9: 複数会話がある場合は最新会話を採用 (選択仕様未定義)
- #10: Track lock は UI 操作入口の抑止まで。既存カスタム Remotion コード内で独自実装された編集 UI や将来追加される別経路の操作は、追加時に同じ lock 契約へ接続する
- #10: volumeScale 導入前の旧テンプレートクリップファイルは未カスタムなら sync 時に自動移行するが、レンダラ本体をカスタム済みのファイルは対象外 (該当クリップは track mute が効かないまま。LLM への再生成依頼で解消できる)
