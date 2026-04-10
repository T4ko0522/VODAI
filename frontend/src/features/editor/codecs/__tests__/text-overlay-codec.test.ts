import { describe, expect, it } from "vitest";

import type { TextOverlayStyle } from "../../schemas";
import { decodeTextOverlay, encodeTextOverlay } from "../text-overlay-codec";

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
      animation: "none",
    };

    const props = encodeTextOverlay(overlay);

    expect(props.rotation).toBe(0);
    expect(props.textShadow).toBe("none");
    expect(props.strokes).toEqual([]);
    expect(props.dropShadows).toEqual([]);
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
      animation: "fade-in",
    };

    const props = encodeTextOverlay(overlay);

    expect(props.rotation).toBe(15);
    expect(props.strokes).toEqual([{ color: "#000000", width: 4 }]);
    expect(props.dropShadows).toEqual([{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }]);
    expect(props.animation).toBe("fade-in");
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
      textShadow: "none",
      strokes: [],
      dropShadows: [{ color: "#000000", offsetX: 2, offsetY: 2, blur: 2 }],
      animation: "none",
    };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    expect(result!.dropShadows).toEqual([{ color: "#000000", offsetX: 2, offsetY: 2, blur: 2 }]);
  });

  it("欠損フィールドにデフォルト値を適用する", () => {
    const raw = {
      text: "最小入力",
    };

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
    expect(result!.animation).toBe("none");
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
        { color: "#ff0000" }, // offsetX/Y/blur 欠損 → スキーマ検証で除外
      ],
      animation: "none",
    };

    const result = decodeTextOverlay(raw);

    expect(result).not.toBeNull();
    // catch([]) により不正配列全体がフォールバックされる
    // Zod の array catch は配列全体を置換するのではなく個別要素を検証する
    // 不正要素が含まれる場合は catch([]) で空配列にフォールバック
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
        { color: "#fff" }, // width 欠損
      ],
      animation: "none",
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
      strokes: [{ color: "#ffffff", width: 4 }],
      dropShadows: [{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }],
      animation: "slide-up",
    };

    const encoded = encodeTextOverlay(original);
    const decoded = decodeTextOverlay(encoded);

    // encode は textShadow: undefined → "none" にシリアライズするため
    // decode 結果では "none" が保持される
    expect(decoded).toEqual({
      ...original,
      textShadow: "none",
    });
  });
});
