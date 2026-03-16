"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";
import { EditorInitLoadingScreen } from "../shared/components/loading-skeleton";
// import { useIsMobile } from "@/hooks/use-mobile";
// import { MobileEditorNotice } from "./components/mobile-editor-notice";

const Editor = dynamic(() => import("../domains/layout/components/editor").then(mod => mod.Editor), { ssr: false });

function App() {
  return (
    <Suspense fallback={<EditorInitLoadingScreen step="hydration" />}>
      <Editor />
    </Suspense>
  );
}

export default App;
