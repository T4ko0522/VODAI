"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";
import { EditorInitLoadingScreen } from "../shared/components/loading-skeleton";
// import { useIsMobile } from "@/hooks/use-mobile";
// import { MobileEditorNotice } from "./components/mobile-editor-notice";

const Editor = dynamic(() => import("../domains/layout/components/editor").then(mod => mod.Editor), { ssr: false });

function EditorContent() {
  // const isMobile = useIsMobile();
  // if (isMobile) {
  //   return <MobileEditorNotice />;
  // }

  return (
    <Editor />
  );
}

function App() {
  return (
    <Suspense fallback={<EditorInitLoadingScreen step="hydration" />}>
      <EditorContent />
    </Suspense>
  );
}

export default App;
