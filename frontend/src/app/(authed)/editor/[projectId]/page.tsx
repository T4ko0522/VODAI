import EditorApp from "@/features/editor/app/editor-screen";

/**
 * プロジェクトエディタ画面。
 * ホームのプロジェクトカード（ボタン以外）をクリックするとここに遷移する。
 *
 * projectId は親 layout の generateMetadata で参照しており、
 * このページ自体は EditorApp（クライアント側で projectId を解決する）
 * を描画するだけなので props を取らない。
 */
export default function EditorPage() {
  return (
    <div className="size-full">
      <EditorApp />
    </div>
  );
}
