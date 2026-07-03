import type { TextOverlayStyle } from "../../schemas";

import { describe, expect, it } from "vitest";
import { FONT_SIZE_LIMITS } from "../../constants";
import { DEFAULT_ANIMATION, textOverlayStyleSchema } from "../../schemas";
import { decodeTextOverlay, encodeTextOverlay } from "../text-overlay-codec";

const NONE = DEFAULT_ANIMATION;

describe("encodeTextOverlay", () => {
  it("optional フィールドにデフォルト値を充填する", () => {
    const overlay: TextOverlayStyle = {
      text: "テスト",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: NONE,
    };

    const props = encodeTextOverlay(overlay);

    expect(props.rotation).toBe(0);
    expect(props.textShadow).toBe("none");
    expect(props.strokes).toEqual([]);
    expect(props.dropShadows).toEqual([]);
    expect(props.backgroundPaddingX).toBeUndefined();
    expect(props.backgroundPaddingY).toBeUndefined();
  });

  it("backgroundPaddingX/Y が指定されている場合はそのまま含める", () => {
    const overlay: TextOverlayStyle = {
      text: "テスト",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      backgroundPaddingX: 24,
      backgroundPaddingY: 12,
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: NONE,
    };

    const props = encodeTextOverlay(overlay);

    expect(props.backgroundPaddingX).toBe(24);
    expect(props.backgroundPaddingY).toBe(12);
  });

  it("明示的な値を保持する", () => {
    const overlay: TextOverlayStyle = {
      text: "テスト",
      fontSize: 72,
      fontFamily: "Noto Sans JP",
      fontWeight: 700,
      color: "#ff0000",
      backgroundColor: "#000000",
      backgroundOpacity: 80,
      textAlign: "left",
      position: { x: 10, y: 90 },
      rotation: 15,
      strokes: [{ color: "#000000", width: 4 }],
      dropShadows: [{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }],
      animation: { enter: "fade-in", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
    };

    const props = encodeTextOverlay(overlay);

    expect(props.rotation).toBe(15);
    expect(props.strokes).toEqual([{ color: "#000000", width: 4 }]);
    expect(props.dropShadows).toEqual([{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }]);
    expect(props.animation).toEqual({ enter: "fade-in", enterDuration: 0.5, exit: "none", exitDuration: 0.5 });
  });
});

describe("decodeTextOverlay", () => {
  it("text フィールドがない場合は null を返す", () => {
    expect(decodeTextOverlay({ fontSize: 48 })).toBeNull();
  });

  it("text が string でない場合は null を返す", () => {
    expect(decodeTextOverlay({ text: 123 })).toBeNull();
  });

  it("完全な props を正しくデコードする", () => {
    const raw = {
      text: "テスト",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      rotation: 0,
      strokes: [],
      dropShadows: [{ color: "#000000", offsetX: 2, offsetY: 2, blur: 2 }],
      animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
    };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    expect(result!.dropShadows).toEqual([{ color: "#000000", offsetX: 2, offsetY: 2, blur: 2 }]);
    expect(result!.animation).toEqual(NONE);
  });

  it("欠損フィールドにデフォルト値を適用する", () => {
    const raw = { text: "最小入力" };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    expect(result!.fontSize).toBe(48);
    expect(result!.fontFamily).toBe("Inter, sans-serif");
    expect(result!.fontWeight).toBe("bold");
    expect(result!.color).toBe("#ffffff");
    expect(result!.textAlign).toBe("center");
    expect(result!.position).toEqual({ x: 50, y: 50 });
    expect(result!.strokes).toEqual([]);
    expect(result!.dropShadows).toEqual([]);
    expect(result!.animation).toEqual(NONE);
  });

  it("fontSize が上限を超える場合は lenient に上限へクランプする", () => {
    const result = decodeTextOverlay({ text: "巨大テロップ", fontSize: 1500 });

    expect(result).not.toBeNull();
    expect(result!.fontSize).toBe(FONT_SIZE_LIMITS.MAX);
  });

  it("旧形式 'fade-in' を新形式に変換する", () => {
    const raw = { text: "legacy", animation: "fade-in" };
    const result = decodeTextOverlay(raw);
    expect(result!.animation).toEqual({ enter: "fade-in", enterDuration: 0.5, exit: "none", exitDuration: 0.5 });
  });

  it("旧形式 'fade-out' を exit に変換する", () => {
    const raw = { text: "legacy", animation: "fade-out" };
    const result = decodeTextOverlay(raw);
    expect(result!.animation).toEqual({ enter: "none", enterDuration: 0.5, exit: "fade-out", exitDuration: 0.5 });
  });

  it("旧形式 'slide-up' を enter に変換する", () => {
    const raw = { text: "legacy", animation: "slide-up" };
    const result = decodeTextOverlay(raw);
    expect(result!.animation).toEqual({ enter: "slide-up", enterDuration: 0.5, exit: "none", exitDuration: 0.5 });
  });

  it("不正な dropShadows 要素を除外する", () => {
    const raw = {
      text: "テスト",
      fontSize: 48,
      fontFamily: "Inter",
      fontWeight: "bold",
      color: "#fff",
      backgroundColor: "#000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      dropShadows: [
        { color: "#000000", offsetX: 2, offsetY: 2, blur: 2 },
        { color: "#ff0000" },
      ],
      animation: NONE,
    };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    expect(result!.dropShadows).toEqual([]);
  });

  it("不正な strokes 要素で catch が発動する", () => {
    const raw = {
      text: "テスト",
      fontSize: 48,
      fontFamily: "Inter",
      fontWeight: "bold",
      color: "#fff",
      backgroundColor: "#000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      strokes: [
        { color: "#000", width: 3 },
        { color: "#fff" },
      ],
      animation: NONE,
    };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    expect(result!.strokes).toEqual([]);
  });

  it("encode → decode のラウンドトリップが一致する", () => {
    const original: TextOverlayStyle = {
      text: "ラウンドトリップ",
      fontSize: 64,
      fontFamily: "Noto Sans JP",
      fontWeight: 700,
      color: "#ff3333",
      backgroundColor: "#000000",
      backgroundOpacity: 50,
      textAlign: "right",
      position: { x: 80, y: 20 },
      rotation: 10,
      backgroundPaddingX: 32,
      backgroundPaddingY: 16,
      strokes: [{ color: "#ffffff", width: 4 }],
      dropShadows: [{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }],
      animation: { enter: "slide-up", enterDuration: 1.0, exit: "fade-out", exitDuration: 0.8 },
    };

    const encoded = encodeTextOverlay(original);
    const decoded = decodeTextOverlay(encoded);

    expect(decoded).toEqual({
      ...original,
      textShadow: "none",
    });
  });
});

describe("textOverlayStyleSchema", () => {
  it("fontSize は 1000px まで許可し、1000px 超は拒否する", () => {
    const validOverlay: TextOverlayStyle = {
      text: "大きいテロップ",
      fontSize: 1000,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: NONE,
    };

    expect(textOverlayStyleSchema.safeParse(validOverlay).success).toBe(true);
    expect(textOverlayStyleSchema.safeParse({ ...validOverlay, fontSize: 1001 }).success).toBe(false);
  });

  it("backgroundPaddingX/Y は未指定を許可し、0-200px の範囲でのみ許可する", () => {
    const baseOverlay: TextOverlayStyle = {
      text: "パディングテスト",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: NONE,
    };

    expect(textOverlayStyleSchema.safeParse(baseOverlay).success).toBe(true);
    expect(textOverlayStyleSchema.safeParse({ ...baseOverlay, backgroundPaddingX: 0, backgroundPaddingY: 200 }).success).toBe(true);
    expect(textOverlayStyleSchema.safeParse({ ...baseOverlay, backgroundPaddingX: -1 }).success).toBe(false);
    expect(textOverlayStyleSchema.safeParse({ ...baseOverlay, backgroundPaddingY: 201 }).success).toBe(false);
  });
});
