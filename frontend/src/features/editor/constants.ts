// Editor constants for consistent values across components

export const FONT_SIZE_LIMITS = {
  MIN: 12,
  MAX: 1000,
  SLIDER_MAX: 300,
} as const;

// テキスト背景ボックスの padding (px)。schema / codec / インスペクタ UI で共有する
export const BACKGROUND_PADDING_LIMITS = {
  MIN: 0,
  MAX: 200,
} as const;

// backgroundPaddingX/Y 未指定時のデフォルト padding "0.25em 0.5em" を px 換算するための係数
// (描画側 getTextBoxPadding とインスペクタのスライダー初期値で共有する)
export const DEFAULT_PADDING_EM = {
  X: 0.5,
  Y: 0.25,
} as const;

// Timeline
export const TIMELINE_CONSTANTS = {
  MIN_ZOOM: 0.1,
  MAX_ZOOM: 4,
  DEFAULT_ZOOM: 1,
  SNAP_THRESHOLD: 10, // pixels
  TRACK_HEIGHT: 80,
  RULER_HEIGHT: 30,
  CLIP_MIN_WIDTH: 20,
  VIRTUALIZATION_BUFFER: 200, // pixels outside viewport to render
} as const;

// Playback
export const PLAYBACK_CONSTANTS = {
  DEFAULT_FPS: 30,
  PREVIEW_FPS: 30,
  EXPORT_FPS: 30,
  SEEK_STEP_SMALL: 1 / 30, // one frame at 30fps
  SEEK_STEP_LARGE: 1, // one second
} as const;

// Export
export const EXPORT_CONSTANTS = {
  RESOLUTIONS: {
    "720p": { width: 1280, height: 720 },
    "1080p": { width: 1920, height: 1080 },
  },
  DEFAULT_BITRATE: 8000000, // 8 Mbps
  AUDIO_SAMPLE_RATE: 48000,
} as const;

// Auto-save
export const AUTOSAVE_CONSTANTS = {
  DEBOUNCE_MS: 1500,
  MAX_RETRY: 5,
  BACKOFF_BASE_MS: 1000,
  BACKOFF_CAP_MS: 30_000,
} as const;

// UI
export const UI_CONSTANTS = {
  DEBOUNCE_MS: 16, // ~60fps
  THROTTLE_MS: 100,
} as const;

// Editor panel layout (react-resizable-panels)
// PanelGroup / Panel sizes are percentages (0-100) of their parent group, not px.
// The values below convert the previous hand-rolled px min/max/default constraints
// (see git history of use-editor-resize.ts, now removed) into equivalent
// percentages using an assumed reference viewport. This is only an approximation
// used to pick sensible defaults — react-resizable-panels always works in %, so
// the actual pixel size still depends on the real viewport width/height.
// - Horizontal reference width: 1440px (typical laptop viewport, minus the ~72px
//   fixed icon-rail sidebar which sits outside the PanelGroup, i.e. --sidebar-width
//   4.5rem set in editor.tsx's SidebarProvider)
// - Vertical reference height: 830px (preview + timeline column height, i.e. the
//   viewport minus header/tab-bar/status-bar chrome, on a ~900px tall viewport)
export const PANEL_LAYOUT_CONSTANTS = {
  // localStorage key used by PanelGroup's autoSaveId. The nested (vertical)
  // center PanelGroup uses `${STORAGE_KEY}:center` since each PanelGroup persists
  // its own layout under its own autoSaveId.
  STORAGE_KEY: "vodai:editor:layout",

  // 左サイドパネル（メディア等）— 旧 SIDEBAR_MIN/MAX/DEFAULT_WIDTH (200 / 500 / 300px) を
  // 1440px 基準で% 換算
  SIDEBAR_MIN_SIZE: 14, // 200px
  SIDEBAR_MAX_SIZE: 35, // 500px
  SIDEBAR_DEFAULT_SIZE: 21, // 300px

  // 中央カラム（プレビュー + タイムライン）— 左右パネルが最大まで広がっても
  // 中央に一定のスペースを残すための下限
  CENTER_MIN_SIZE: 25,

  // 右パネル（チャット/インスペクタ）— 旧 CHAT_PANEL_MIN/MAX/DEFAULT_WIDTH (280 / 480 / 320px)
  CHAT_MIN_SIZE: 19, // 280px
  CHAT_MAX_SIZE: 33, // 480px
  CHAT_DEFAULT_SIZE: 22, // 320px

  // プレビュー — タイムラインを最大まで広げてもプレビューに一定の高さを残すための
  // 下限（旧実装の `window.innerHeight - 300` によるタイムライン上限クッションの代替）
  PREVIEW_MIN_SIZE: 30,

  // タイムライン — 旧 TIMELINE_MIN/MAX/DEFAULT_HEIGHT (150 / 500 / 280px) を
  // 830px 基準で% 換算
  TIMELINE_MIN_SIZE: 18, // 150px
  TIMELINE_MAX_SIZE: 60, // 500px
  TIMELINE_DEFAULT_SIZE: 34, // 280px
} as const;

// Media
export const MEDIA_CONSTANTS = {
  DEFAULT_CLIP_DURATION: 5,
  MAX_CLIP_DURATION: 300, // 5 minutes
  SUPPORTED_VIDEO_FORMATS: ["video/mp4", "video/webm", "video/quicktime"],
  SUPPORTED_IMAGE_FORMATS: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  SUPPORTED_AUDIO_FORMATS: ["audio/mpeg", "audio/wav", "audio/ogg"],
  THUMBNAIL_WIDTH: 160,
  THUMBNAIL_HEIGHT: 90,
} as const;

const CLIP_COLOR_TOKENS = {
  video: {
    bg: "indigo-700",
    hover: "indigo-600",
    border: "indigo-400/40",
    bar: "indigo-500",
  },
  image: {
    bg: "teal-700",
    hover: "teal-600",
    border: "teal-400/40",
    bar: "teal-500",
  },
  audio: {
    bg: "green-800",
    hover: "green-700",
    border: "green-500/40",
    bar: "green-500",
  },
  text: {
    bg: "pink-800",
    hover: "pink-700",
    border: "pink-400/40",
    bar: "pink-500",
  },
  effect: {
    bg: "violet-700",
    hover: "violet-600",
    border: "violet-400/40",
    bar: "violet-500",
  },
} as const;

const CLIP_BAR_HEX = {
  "indigo-500": "#6366f1",
  "teal-500": "#14b8a6",
  "green-500": "#22c55e",
  "pink-500": "#ec4899",
  "violet-500": "#8b5cf6",
} as const satisfies Record<(typeof CLIP_COLOR_TOKENS)[keyof typeof CLIP_COLOR_TOKENS]["bar"], string>;

function clipColorClasses(type: keyof typeof CLIP_COLOR_TOKENS) {
  const color = CLIP_COLOR_TOKENS[type];

  return {
    bg: `bg-${color.bg}`,
    hover: `hover:bg-${color.hover}`,
    border: `border-${color.border}`,
    bar: CLIP_BAR_HEX[color.bar],
  };
}

// Colors (Premiere Pro inspired palette)
export const EDITOR_COLORS = {
  // Clip colors — Premiere-style: video=indigo/purple, audio=green, image=teal, text=pink
  clip: {
    video: clipColorClasses("video"),
    image: clipColorClasses("image"),
    audio: clipColorClasses("audio"),
    text: clipColorClasses("text"),
    effect: clipColorClasses("effect"),
  },
  // Theme-based selection (uses CSS variables)
  selection: {
    ring: "ring-2 ring-[var(--accent-primary)]",
    bg: "bg-[var(--accent-primary)]/20",
    border: "border-[var(--accent-primary)]",
  },
  // Playhead — Premiere blue
  playhead: {
    line: "bg-(--accent-primary)",
    handle: "bg-(--accent-primary) border-(--accent-hover)",
    shadow: "shadow-(--accent-primary)/50",
  },
  snapLine: {
    line: "bg-yellow-400",
    glow: "shadow-yellow-400/50",
  },
  marker: {
    default: "bg-orange-500",
    hover: "bg-orange-400",
  },
  // Status colors - semantic, should not be themed
  status: {
    success: {
      bg: "bg-emerald-500/15",
      border: "border-emerald-500/25",
      text: "text-emerald-400",
      icon: "text-emerald-500",
    },
    warning: {
      bg: "bg-amber-500/15",
      border: "border-amber-500/25",
      text: "text-amber-400",
      icon: "text-amber-500",
    },
    error: {
      bg: "bg-red-500/15",
      border: "border-red-500/25",
      text: "text-red-400",
      icon: "text-red-500",
    },
    info: {
      bg: "bg-sky-500/15",
      border: "border-sky-500/25",
      text: "text-sky-400",
      icon: "text-sky-500",
    },
  },
} as const;

// Helper function to get clip colors by type
export function getClipColors(type: "video" | "image" | "audio" | "text" | "effect") {
  return EDITOR_COLORS.clip[type];
}

// Transitions
export const TRANSITION_TYPES = [
  { type: "none", label: "None", duration: 0 },
  { type: "cross-dissolve", label: "Cross Dissolve", duration: 1 },
  { type: "fade-black", label: "Dip to Black", duration: 1 },
  { type: "fade-white", label: "Dip to White", duration: 1 },
  { type: "wipe-left", label: "Wipe Left", duration: 1 },
  { type: "wipe-right", label: "Wipe Right", duration: 1 },
] as const;

// Video models
export const VIDEO_MODELS = [
  { id: "fal-ai/minimax-video", name: "Minimax", description: "Fast generation" },
  { id: "fal-ai/hunyuan-video", name: "Hunyuan", description: "Best quality" },
  { id: "fal-ai/veo-2", name: "Veo 2", description: "Google's latest" },
] as const;

// Aspect ratios
export const ASPECT_RATIOS = [
  { value: "16:9", label: "16:9 (Landscape)", width: 1920, height: 1080 },
  { value: "9:16", label: "9:16 (Portrait)", width: 1080, height: 1920 },
  { value: "1:1", label: "1:1 (Square)", width: 1080, height: 1080 },
  { value: "4:3", label: "4:3 (Standard)", width: 1440, height: 1080 },
  { value: "21:9", label: "21:9 (Cinematic)", width: 2560, height: 1080 },
] as const;
