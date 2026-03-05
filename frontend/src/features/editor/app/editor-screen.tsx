"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";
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
    <Suspense
      fallback={(
        <div className="flex h-screen items-center justify-center bg-(--surface-0) text-white">
          Loading editor...
        </div>
      )}
    >
      <EditorContent />
    </Suspense>
  );
}

export default App;
