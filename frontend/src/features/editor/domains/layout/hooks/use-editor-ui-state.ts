"use client";

import type * as React from "react";
import type { Marker } from "../../../types";
import type { ChatMessage } from "../../panels/components/editor-chat";
import type { SidebarView } from "../components/sidebar";

import { useCallback, useEffect, useState } from "react";

const FAVORITES_STORAGE_PREFIX = "vodai-editor-favorites-";

function getFavoritesStorageKey(storageKey: string): string {
  return `${FAVORITES_STORAGE_PREFIX}${storageKey}`;
}

function loadFavoritesFromStorage(storageKey: string): string[] {
  try {
    const raw = typeof window !== "undefined"
      ? localStorage.getItem(getFavoritesStorageKey(storageKey))
      : null;
    if (raw == null)
      return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed))
      return [];
    return parsed.filter((id): id is string => typeof id === "string");
  }
  catch {
    return [];
  }
}

function saveFavoritesToStorage(storageKey: string, ids: string[]): void {
  try {
    if (typeof window === "undefined")
      return;
    localStorage.setItem(getFavoritesStorageKey(storageKey), JSON.stringify(ids));
  }
  catch {
    // quota or private mode
  }
}

type UseEditorUiStateParams = {
  onSeek: (time: number) => void
  /** プロジェクトごとのストレージキー（例: toEditorProjectId(projectId)）。お気に入りを localStorage に永続化するために使用 */
  storageKey: string
};

type UseEditorUiStateResult = {
  activeView: SidebarView
  isPanelOpen: boolean
  setIsPanelOpen: React.Dispatch<React.SetStateAction<boolean>>
  playerZoom: number
  setPlayerZoom: React.Dispatch<React.SetStateAction<number>>
  isCinemaMode: boolean
  setIsCinemaMode: React.Dispatch<React.SetStateAction<boolean>>
  isShortcutsOpen: boolean
  setIsShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>
  isSafeGuidesVisible: boolean
  setIsSafeGuidesVisible: React.Dispatch<React.SetStateAction<boolean>>
  isLooping: boolean
  setIsLooping: React.Dispatch<React.SetStateAction<boolean>>
  selectedTextPresetId: string | null
  setSelectedTextPresetId: React.Dispatch<React.SetStateAction<string | null>>
  favoriteMediaIds: string[]
  toggleFavoriteMedia: (mediaId: string) => void
  chatMessages: ChatMessage[]
  markers: Marker[]
  showAddMarkerDialog: boolean
  setShowAddMarkerDialog: React.Dispatch<React.SetStateAction<boolean>>
  handleViewChange: (view: SidebarView) => void
  handleTogglePanel: () => void
  handleSendChatMessage: (content: string) => void
  handleAddMarker: (marker: Omit<Marker, "id">) => void
  handleMarkerClick: (marker: Marker) => void
  handleMarkerDelete: (markerId: string) => void
  handleMarkerUpdate: (markerId: string, changes: Partial<Marker>) => void
};

export function useEditorUiState({ onSeek, storageKey }: UseEditorUiStateParams): UseEditorUiStateResult {
  const [activeView, setActiveView] = useState<SidebarView>("media");
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [playerZoom, setPlayerZoom] = useState(1);
  const [isCinemaMode, setIsCinemaMode] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSafeGuidesVisible, setIsSafeGuidesVisible] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [selectedTextPresetId, setSelectedTextPresetId] = useState<string | null>(null);
  const [favoriteMediaIds, setFavoriteMediaIds] = useState<string[]>(() => loadFavoritesFromStorage(storageKey));
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [showAddMarkerDialog, setShowAddMarkerDialog] = useState(false);

  useEffect(() => {
    // プロジェクト切替時にそのプロジェクトの localStorage からお気に入りを復元
    setFavoriteMediaIds(loadFavoritesFromStorage(storageKey));
    // プロジェクト切替時にそのプロジェクトの localStorage からお気に入りを復元するため
  }, [storageKey]);

  const toggleFavoriteMedia = useCallback((mediaId: string) => {
    setFavoriteMediaIds((prev) => {
      const next = prev.includes(mediaId) ? prev.filter(id => id !== mediaId) : [...prev, mediaId];
      saveFavoritesToStorage(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const handleViewChange = useCallback((view: SidebarView) => {
    setActiveView(view);
    setIsPanelOpen(true);
  }, []);

  const handleTogglePanel = useCallback(() => {
    setIsPanelOpen(p => !p);
  }, []);

  const handleSendChatMessage = useCallback((content: string) => {
    setChatMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}`, role: "user", content },
    ]);
    // TODO: ここで LLM API を呼び、応答を assistant として追加する
  }, []);

  const handleAddMarker = useCallback((marker: Omit<Marker, "id">) => {
    const newMarker: Marker = {
      ...marker,
      id: `marker-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    };
    setMarkers(prev => [...prev, newMarker].sort((a, b) => a.time - b.time));
  }, []);

  const handleMarkerClick = useCallback((marker: Marker) => {
    onSeek(marker.time);
  }, [onSeek]);

  const handleMarkerDelete = useCallback((markerId: string) => {
    setMarkers(prev => prev.filter(m => m.id !== markerId));
  }, []);

  const handleMarkerUpdate = useCallback((markerId: string, changes: Partial<Marker>) => {
    setMarkers(prev =>
      prev.map(m => (m.id === markerId ? { ...m, ...changes } : m)).sort((a, b) => a.time - b.time),
    );
  }, []);

  return {
    activeView,
    isPanelOpen,
    setIsPanelOpen,
    playerZoom,
    setPlayerZoom,
    isCinemaMode,
    setIsCinemaMode,
    isShortcutsOpen,
    setIsShortcutsOpen,
    isSafeGuidesVisible,
    setIsSafeGuidesVisible,
    isLooping,
    setIsLooping,
    selectedTextPresetId,
    setSelectedTextPresetId,
    favoriteMediaIds,
    toggleFavoriteMedia,
    chatMessages,
    markers,
    showAddMarkerDialog,
    setShowAddMarkerDialog,
    handleViewChange,
    handleTogglePanel,
    handleSendChatMessage,
    handleAddMarker,
    handleMarkerClick,
    handleMarkerDelete,
    handleMarkerUpdate,
  };
}
