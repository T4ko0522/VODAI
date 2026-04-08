"use client";

import type { CollectedStyle, TailwindConfig } from "../../workspace/services/workspace-bundler";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GOOGLE_FONTS_URL } from "../../panels/constants/google-fonts";

type PreviewIFrameProps = {
  collectedStyles: CollectedStyle[]
  tailwindConfig: TailwindConfig
  children: React.ReactNode
};

/**
 * CSS-isolated preview container using a same-origin iframe.
 *
 * Renders children into the iframe body via React portal.
 * Workspace CSS and Tailwind CDN are injected into the iframe's head,
 * preventing style leakage to the host Next.js page.
 * Destroying the iframe automatically cleans up all injected styles.
 */
export function PreviewIFrame({ collectedStyles, tailwindConfig, children }: PreviewIFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);

  // Initialize iframe document after mount.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe)
      return;

    const init = () => {
      const doc = iframe.contentDocument;
      if (!doc)
        return;

      // Write a clean document with proper height chain
      doc.open();
      doc.write("<!doctype html><html style=\"height:100%;margin:0;background:#000\"><head></head><body style=\"height:100%;margin:0;overflow:hidden;background:#000\"></body></html>");
      doc.close();

      // Inject Google Fonts into iframe for text overlay rendering
      const fontLink = doc.createElement("link");
      fontLink.rel = "stylesheet";
      fontLink.href = GOOGLE_FONTS_URL;
      doc.head.appendChild(fontLink);

      // Hide text overlays in Player — preview-overlay renders them instead
      const hideTextStyle = doc.createElement("style");
      hideTextStyle.textContent = "[data-vodai-text-overlay] { visibility: hidden !important; }";
      doc.head.appendChild(hideTextStyle);

      // Defer state update to satisfy react-hooks-extra/no-direct-set-state-in-use-effect
      queueMicrotask(() => setMountNode(doc.body));
    };

    // contentDocument is available immediately for same-origin (about:blank)
    if (iframe.contentDocument) {
      init();
    }
    else {
      // Fallback: wait for load event
      iframe.addEventListener("load", init, { once: true });
      return () => iframe.removeEventListener("load", init);
    }
  }, []);

  // Inject collected styles into iframe head
  useEffect(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc || !mountNode)
      return;

    // Clear previous workspace styles
    const existing = doc.head.querySelectorAll("style[data-vodai-ws]");
    existing.forEach(el => el.remove());

    // Inject new styles
    for (const { path, css } of collectedStyles) {
      const style = doc.createElement("style");
      style.setAttribute("data-vodai-ws", path);
      style.textContent = css;
      doc.head.appendChild(style);
    }
  }, [collectedStyles, mountNode]);

  // Inject Tailwind CDN into iframe
  useEffect(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc || !mountNode)
      return;

    // Clear previous Tailwind elements
    const oldScript = doc.head.querySelector("script[data-vodai-tw]");
    const oldInput = doc.head.querySelector("style[data-vodai-tw-input]");
    oldScript?.remove();
    oldInput?.remove();

    if (!tailwindConfig.enabled)
      return;

    // Inject input style with @import + @theme
    const inputStyle = doc.createElement("style");
    inputStyle.setAttribute("type", "text/tailwindcss");
    inputStyle.setAttribute("data-vodai-tw-input", "");
    inputStyle.textContent = `@import "tailwindcss";\n${tailwindConfig.themeCSS}`;
    doc.head.appendChild(inputStyle);

    // Inject @tailwindcss/browser CDN script
    const script = doc.createElement("script");
    script.setAttribute("data-vodai-tw", "");
    script.src = tailwindConfig.cdnUrl;
    script.type = "module";
    doc.head.appendChild(script);
  }, [tailwindConfig, mountNode]);

  // Use absolute positioning so the iframe fills the parent container
  // (the parent div already has position: relative)
  return (
    <>
      <iframe
        ref={iframeRef}
        title="Workspace preview"
        // React portal で同一オリジン DOM 操作が必要なため allow-same-origin は必須。
        // top navigation / form / popup などは禁止して攻撃面を最小化する。
        // eslint-disable-next-line react-dom/no-unsafe-iframe-sandbox -- portal 用 (#7)
        sandbox="allow-scripts allow-same-origin"
        style={{
          border: "none",
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          display: "block",
        }}
      />
      {mountNode && createPortal(children, mountNode)}
    </>
  );
}
