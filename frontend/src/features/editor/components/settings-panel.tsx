"use client";

import { skipToken } from "@reduxjs/toolkit/query";
import { useParams } from "next/navigation";
import { memo, useCallback, useState } from "react";
import { useGetProjectQuery, useUpdateProjectMutation } from "@/features/projects/projectsApi";
import { ASPECT_RATIOS, PLAYBACK_CONSTANTS } from "../constants";
import { SettingsIcon } from "./icons";
import {
  NumberInput,
  PanelContainer,
  PanelContent,
  PanelSectionBordered,
  Select,
  Toggle,
} from "./panel-primitives";

const PROJECT_TITLE_MAX_LENGTH = 120;

type ProjectSettings = {
  projectName: string
  aspectRatio: string
  frameRate: number
  defaultClipDuration: number
  autoSave: boolean
  autoSaveInterval: number
  snapToGrid: boolean
  showWaveforms: boolean
  showThumbnails: boolean
};

type SettingsPanelProps = {
  onClose: () => void
  defaultDuration: number
  onDurationChange: (val: number) => void
  projectSettings?: Partial<ProjectSettings>
  onSettingsChange?: (settings: Partial<ProjectSettings>) => void
};

export const SettingsPanel = memo(({
  defaultDuration,
  onDurationChange,
  projectSettings,
  onSettingsChange,
}: SettingsPanelProps) => {
  const params = useParams();
  const projectId = typeof params?.projectId === "string" ? params.projectId : undefined;
  const { data } = useGetProjectQuery(projectId ?? skipToken);
  const [updateProject] = useUpdateProjectMutation();
  const projectTitle = data?.project?.title ?? "新規プロジェクト";

  const [localProjectNameEdit, setLocalProjectNameEdit] = useState<string | null>(null);
  const displayProjectName = localProjectNameEdit ?? projectTitle;

  const [settings, setSettings] = useState<ProjectSettings>({
    projectName: projectSettings?.projectName || projectTitle,
    aspectRatio: projectSettings?.aspectRatio || "16:9",
    frameRate: projectSettings?.frameRate || PLAYBACK_CONSTANTS.DEFAULT_FPS,
    defaultClipDuration: defaultDuration,
    autoSave: projectSettings?.autoSave ?? true,
    autoSaveInterval: projectSettings?.autoSaveInterval || 60,
    snapToGrid: projectSettings?.snapToGrid ?? true,
    showWaveforms: projectSettings?.showWaveforms ?? true,
    showThumbnails: projectSettings?.showThumbnails ?? true,
  });

  const saveProjectName = useCallback(() => {
    if (!projectId)
      return;
    const value = localProjectNameEdit ?? projectTitle;
    const trimmed = value.trim().slice(0, PROJECT_TITLE_MAX_LENGTH);
    if (trimmed && trimmed !== projectTitle) {
      updateProject({ projectId, body: { title: trimmed } });
    }
    setLocalProjectNameEdit(null);
  }, [projectId, localProjectNameEdit, projectTitle, updateProject]);

  const updateSetting = useCallback(
    <K extends keyof ProjectSettings>(key: K, value: ProjectSettings[K]) => {
      setSettings((prev) => {
        const next = { ...prev, [key]: value };
        onSettingsChange?.(next);
        return next;
      });
      if (key === "defaultClipDuration") {
        onDurationChange(value as number);
      }
    },
    [onSettingsChange, onDurationChange],
  );

  return (
    <PanelContainer>
      <PanelContent>
        {/* Project Info Section */}
        <PanelSectionBordered title="Project" icon={<SettingsIcon className="size-4 text-(--accent-text)" />}>
          <div className="space-y-1.5">
            <label className="text-xs text-neutral-400">プロジェクト名</label>
            <input
              type="text"
              value={displayProjectName}
              onChange={e => setLocalProjectNameEdit(e.target.value || null)}
              onBlur={saveProjectName}
              className="w-full rounded-lg border border-(--border-default) bg-(--surface-0) px-3 py-2 text-sm text-neutral-200 focus:border-(--accent-primary) focus:outline-none"
              placeholder="プロジェクト名を入力"
            />
          </div>

          <Select
            label="アスペクト比"
            value={settings.aspectRatio}
            options={ASPECT_RATIOS.map(ar => ({ value: ar.value, label: ar.label }))}
            onChange={v => updateSetting("aspectRatio", v)}
          />

          <Select
            label="フレームレート"
            value={settings.frameRate}
            options={[
              { value: 24, label: "24 fps (Film)" },
              { value: 25, label: "25 fps (PAL)" },
              { value: 30, label: "30 fps (Standard)" },
              { value: 60, label: "60 fps (Smooth)" },
            ]}
            onChange={v => updateSetting("frameRate", Number(v))}
          />
        </PanelSectionBordered>
        {/* Keyboard Shortcuts */}
        <PanelSectionBordered
          title="キーボードショートカット"
          icon={(
            <svg
              className="size-4 text-purple-400"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="2" y="4" width="20" height="16" rx="2" />
              <path d="M6 8h.01" />
              <path d="M10 8h.01" />
              <path d="M14 8h.01" />
              <path d="M18 8h.01" />
              <path d="M8 12h.01" />
              <path d="M12 12h.01" />
              <path d="M16 12h.01" />
              <path d="M7 16h10" />
            </svg>
          )}
          defaultOpen={false}
        >
          <div className="space-y-2">
            {[
              { keys: "Space", action: "再生 / 一時停止" },
              { keys: "Cmd/Ctrl + Z", action: "元に戻す" },
              { keys: "Cmd/Ctrl + Shift + Z", action: "やり直し" },
              { keys: "Delete / Backspace", action: "クリップを削除" },
              { keys: "Cmd/Ctrl + D", action: "クリップを複製" },
              { keys: "Cmd/Ctrl + A", action: "すべてのクリップを選択" },
              { keys: "Arrow Left/Right", action: "クリップ間を移動" },
              { keys: "Alt + Arrow", action: "クリップを微移動" },
              { keys: "Home / End", action: "先頭/末尾へ移動" },
              { keys: "J / K / L", action: "巻き戻し / 一時停止 / 早送り" },
            ].map(shortcut => (
              <div key={shortcut.action} className="flex items-center justify-between py-1">
                <span className="text-xs text-neutral-400">{shortcut.action}</span>
                <kbd className="rounded-sm border border-(--border-default) bg-(--hover-overlay) px-2 py-0.5 font-mono text-[10px] text-neutral-300">
                  {shortcut.keys}
                </kbd>
              </div>
            ))}
          </div>
        </PanelSectionBordered>
      </PanelContent>
    </PanelContainer>
  );
});

SettingsPanel.displayName = "SettingsPanel";
