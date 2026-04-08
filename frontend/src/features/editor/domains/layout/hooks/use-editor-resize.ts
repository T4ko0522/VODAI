"use client";

import type * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { UI_CONSTANTS } from "../../../constants";
import { useRafCallback } from "../../../shared/hooks/use-debounced-callback";

type UseEditorResizeParams = {
  setIsPanelOpen: React.Dispatch<React.SetStateAction<boolean>>
};

type UseEditorResizeResult = {
  timelineHeight: number
  sidebarWidth: number
  chatPanelWidth: number
  startTimelineResize: (clientY: number) => void
  startSidebarResize: (clientX: number) => void
  startChatResize: (clientX: number) => void
};

export function useEditorResize({ setIsPanelOpen }: UseEditorResizeParams): UseEditorResizeResult {
  const [timelineHeight, setTimelineHeight] = useState<number>(UI_CONSTANTS.TIMELINE_DEFAULT_HEIGHT);
  const [sidebarWidth, setSidebarWidth] = useState<number>(UI_CONSTANTS.SIDEBAR_DEFAULT_WIDTH);
  const [chatPanelWidth, setChatPanelWidth] = useState<number>(UI_CONSTANTS.CHAT_PANEL_DEFAULT_WIDTH);

  const [isResizingTimeline, setIsResizingTimeline] = useState(false);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingChat, setIsResizingChat] = useState(false);

  const timelineResizeRef = useRef<{ startY: number, startHeight: number } | null>(null);
  const sidebarResizeRef = useRef<{ startX: number, startWidth: number } | null>(null);
  const chatResizeRef = useRef<{ startX: number, startWidth: number } | null>(null);

  const handleTimelineResize = useRafCallback((e: MouseEvent) => {
    if (!timelineResizeRef.current)
      return;

    const deltaY = timelineResizeRef.current.startY - e.clientY;
    const maxH = typeof window !== "undefined" ? window.innerHeight - 300 : UI_CONSTANTS.TIMELINE_MAX_HEIGHT;
    const newHeight = Math.max(
      UI_CONSTANTS.TIMELINE_MIN_HEIGHT,
      Math.min(maxH, timelineResizeRef.current.startHeight + deltaY),
    );
    setTimelineHeight(newHeight);
  });

  const handleSidebarResize = useRafCallback((e: MouseEvent) => {
    if (!sidebarResizeRef.current)
      return;

    const deltaX = e.clientX - sidebarResizeRef.current.startX;
    const proposedWidth = sidebarResizeRef.current.startWidth + deltaX;

    if (proposedWidth < 150) {
      setIsPanelOpen(false);
      setIsResizingSidebar(false);
      return;
    }

    const newWidth = Math.max(
      UI_CONSTANTS.SIDEBAR_MIN_WIDTH,
      Math.min(UI_CONSTANTS.SIDEBAR_MAX_WIDTH, proposedWidth),
    );
    setSidebarWidth(newWidth);
  });

  const handleChatResize = useRafCallback((e: MouseEvent) => {
    if (!chatResizeRef.current)
      return;

    const deltaX = chatResizeRef.current.startX - e.clientX;
    const proposedWidth = chatResizeRef.current.startWidth + deltaX;
    const newWidth = Math.max(
      UI_CONSTANTS.CHAT_PANEL_MIN_WIDTH,
      Math.min(UI_CONSTANTS.CHAT_PANEL_MAX_WIDTH, proposedWidth),
    );
    setChatPanelWidth(newWidth);
  });

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizingTimeline) {
        handleTimelineResize(e);
      }
      if (isResizingSidebar) {
        handleSidebarResize(e);
      }
      if (isResizingChat) {
        handleChatResize(e);
      }
    };

    const handleMouseUp = () => {
      setIsResizingTimeline(false);
      setIsResizingSidebar(false);
      setIsResizingChat(false);
      timelineResizeRef.current = null;
      sidebarResizeRef.current = null;
      chatResizeRef.current = null;
      document.body.style.cursor = "default";
    };

    if (!(isResizingTimeline || isResizingSidebar || isResizingChat)) {
      return;
    }

    document.body.style.cursor = isResizingTimeline ? "ns-resize" : "ew-resize";
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "default";
    };
  }, [handleChatResize, handleSidebarResize, handleTimelineResize, isResizingChat, isResizingSidebar, isResizingTimeline]);

  const startTimelineResize = useCallback((clientY: number) => {
    setIsResizingTimeline(true);
    timelineResizeRef.current = { startY: clientY, startHeight: timelineHeight };
  }, [timelineHeight]);

  const startSidebarResize = useCallback((clientX: number) => {
    setIsResizingSidebar(true);
    sidebarResizeRef.current = { startX: clientX, startWidth: sidebarWidth };
  }, [sidebarWidth]);

  const startChatResize = useCallback((clientX: number) => {
    setIsResizingChat(true);
    chatResizeRef.current = { startX: clientX, startWidth: chatPanelWidth };
  }, [chatPanelWidth]);

  return {
    timelineHeight,
    sidebarWidth,
    chatPanelWidth,
    startTimelineResize,
    startSidebarResize,
    startChatResize,
  };
}
