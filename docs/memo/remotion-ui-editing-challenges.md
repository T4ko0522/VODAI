# Remotion の動画構成と UI のみ編集の課題

## 1. Remotion の基本原理

Remotion は「各フレームを React コンポーネントとしてレンダリングし、連結して動画にする」アーキテクチャ。

```
フレーム 0    → React render → 画像
フレーム 1    → React render → 画像
...
フレーム N    → React render → 画像
→ すべてを連結 → 動画ファイル
```

### 主要構成要素

| 概念 | 役割 |
|---|---|
| `<Composition>` | 動画エントリポイント。fps / 幅 / 高さ / 総フレーム数を定義 |
| `<Sequence>` | タイムライン上の区間。`from`(開始フレーム) と `durationInFrames`(長さ) で配置 |
| `<OffthreadVideo>` | 動画素材の埋め込み。`startFrom` でソース内オフセット指定 |
| `<Img>`, `<Audio>` | 画像・音声素材 |
| `useCurrentFrame()` | 現在のフレーム番号を取得するフック |
| `interpolate()` | フレーム番号 → 任意の値への補間（アニメーションの基盤） |
| `spring()` | 物理ベースのイージング |

### 核心: すべてが「コード」

```tsx
export const MyVideo: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 30], [0, 1]);

  return (
    <AbsoluteFill>
      <Sequence from={0} durationInFrames={90}>
        <OffthreadVideo src="https://..." />
      </Sequence>
      <Sequence from={30} durationInFrames={60}>
        <div style={{ opacity, fontSize: 48 }}>テロップ</div>
      </Sequence>
    </AbsoluteFill>
  );
};
```

フェードイン、テロップ位置、タイミング — すべて JSX + JavaScript のロジック。
これが Remotion の強みであり、UI 化の最大の難所でもある。

---

## 2. UI のみ編集の課題

### 2.1 コード表現力と UI 操作性のギャップ（最重要課題）

Remotion はコードで表現するため本質的に無限の自由度がある。

- 条件分岐 (`if (frame > 60) ...`)
- ループ (`Array.from({length: 10}).map(...)`)
- 数式ベースアニメーション (`Math.sin(frame * 0.1) * 100`)
- 外部データ駆動 (API レスポンスに応じた動的構成)

UI で表現できるのはこの一部に限定される。
**どこまでを UI 化し、どこからをコードに委ねるかの線引き**が設計上の最重要判断。

### 2.2 アニメーション/エフェクトの抽象化

`interpolate(frame, inputRange, outputRange)` が基盤。

```tsx
const x = interpolate(frame, [0, 30], [0, 200], {
  easing: Easing.bezier(0.25, 0.1, 0.25, 1),
});
```

UI で表現するには:

- キーフレームエディタ（After Effects 風カーブエディタ）が必要
- inputRange/outputRange の概念をユーザーに理解させずに使わせる仕組み
- エフェクトの**プリセット化**（フェードイン、スライド、ズーム等をワンクリック適用）

→ 完全な自由度は諦め、**プリセット + パラメータ調整**が現実的な落としどころ。

### 2.3 タイムラインと Sequence のマッピング

`<Sequence>` はネスト可能で、相対フレーム番号を持つ。

```
Composition (300 frames)
  └─ Sequence from=0 dur=150    ← 親
       └─ Sequence from=30 dur=60  ← 子（親内の相対位置）
```

UI タイムラインは通常**絶対時間（秒）のフラット構造**。変換が必要:

| UI 側 | Remotion 側 |
|---|---|
| 絶対時間 (秒) | 相対フレーム (from, durationInFrames) |
| フラットなトラック | ネスト可能な Sequence |
| ドラッグ&ドロップ | from 値の再計算 |

VODAI では `remotion-timeline-parser.ts` がこの変換を担当。

### 2.4 リアルタイムプレビューのパフォーマンス

UI 操作のたびに:

1. タイムライン状態を更新
2. → Remotion コンポジションの props を再計算
3. → React 再レンダー
4. → Player がフレーム描画

テロップのドラッグ中やトリミング中にリアルタイムプレビューを維持するには、レンダリングコスト管理が必要。
クリップ数増加で顕著になる。

### 2.5 UI 操作 ↔ コード生成の双方向性

VODAI は Monaco エディタでコード直接編集もできるため:

- **UI → コード**: UI 操作を React コードに反映（比較的容易）
- **コード → UI**: 任意のコードをタイムライン UI に反映（極めて困難）

任意の JSX を「トラック」「クリップ」に逆変換するには本質的にコードの意味解析が必要。

実用的な割り切り:

- UI 操作分は構造化データ（JSON/Store）で管理し、コード生成は一方向
- コード直接編集した場合はプレビューのみ提供し、タイムライン UI には反映しない

### 2.6 エフェクト/トランジションの体系化

UI で提供するには**有限のエフェクトカタログ**が必要:

- 各エフェクトの「パラメータスキーマ」定義
- パラメータに対応する UI コントロール（スライダー、カラーピッカー等）
- エフェクトを Remotion コードに変換するシリアライザ

### 2.7 素材管理とソースの多様性

Remotion は URL ベースで素材を参照するが、UI エディタでは:

- ローカルファイルアップロード → Object URL or MinIO 署名 URL への変換
- 素材サムネイル生成（タイムライン表示用）
- 動画の duration 取得（トリミング上限設定に必要）
- 音声波形の描画

---

## 3. VODAI での現実的アプローチ

| 戦略 | 内容 |
|---|---|
| プリセットベース | エフェクト/トランジションは有限カタログから選択 |
| データ駆動 | UI 操作 → 構造化データ(Store) → コード生成の一方向フロー |
| 段階的開放 | 基本操作は UI、高度なカスタマイズはコードエディタで |
| 制約の明示 | UI 編集可能な範囲を明確にし、それ以外は「コードモード」に誘導 |

### VODAI の関連実装

| ファイル | 役割 |
|---|---|
| `stores/workspace-store.ts` | ファイル状態管理 (Zustand) |
| `hooks/use-timeline-state.ts` | タイムライン状態管理 |
| `utils/remotion-timeline-parser.ts` | タイムライン ↔ Remotion 変換 |
| `utils/workspace-bundler.ts` | ブラウザ内バンドラー（詳細は `preview-architecture.md`） |
| `components/code-editor.tsx` | Monaco Editor（コード直接編集） |
| `remotion/main-composition.tsx` | クリップ描画コンポジション |

### 今後の焦点

1. **UI 操作可能なプリミティブの拡充**: クリップ配置、テキスト、基本エフェクトをどこまで増やすか
2. **コード生成との整合維持**: 構造化データとコードの一貫性をどう保つか
