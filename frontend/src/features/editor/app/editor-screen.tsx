"use client";

import dynamic from "next/dynamic";
import { EditorInitLoadingScreen } from "../shared/components/loading-skeleton";

const Editor = dynamic(
  () => import("../domains/layout/components/editor").then(mod => mod.Editor),
  {
    ssr: false,
    loading: () => <EditorInitLoadingScreen step="hydration" />,
  },
);

function EditorScreen() {
  return <Editor />;
}

export default EditorScreen;
