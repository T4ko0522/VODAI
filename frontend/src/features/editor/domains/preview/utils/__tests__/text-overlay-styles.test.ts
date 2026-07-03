import type { TextDropShadow, TextOverlayStyle, TextStroke } from "../../../../types";
import { describe, expect, it } from "vitest";
import { buildDropShadowFilter, buildStrokeLayerStyle, buildTextBodyLayerStyle, buildTextLayerTypography, DEFAULT_TEXT_BOX_PADDING, getTextBoxPadding, TEXT_LAYER_TYPOGRAPHY } from "../text-overlay-styles";

const baseOverlay: TextOverlayStyle = {
  text: "テスト\n複数行",
  fontSize: 48,
  fontFamily: "Inter, sans-serif",
  fontWeight: "bold",
  color: "#ffffff",
  backgroundColor: "#000000",
  backgroundOpacity: 0,
  textAlign: "center",
  position: { x: 50, y: 50 },
  animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
};

describe("buildDropShadowFilter", () => {
  it("空配列のとき none を返す", () => {
    expect(buildDropShadowFilter([])).toBe("none");
  });

  it("単一シャドウを正しい CSS filter に変換する", () => {
    const shadows: TextDropShadow[] = [
      { color: "#000000", offsetX: 2, offsetY: 3, blur: 4 },
    ];
    expect(buildDropShadowFilter(shadows)).toBe("drop-shadow(2px 3px 4px #000000)");
  });

  it("複数シャドウをスペース区切りで連結する", () => {
    const shadows: TextDropShadow[] = [
      { color: "#000000", offsetX: 1, offsetY: 1, blur: 0 },
      { color: "rgba(0,0,0,0.5)", offsetX: 4, offsetY: 4, blur: 2 },
    ];
    const result = buildDropShadowFilter(shadows);
    expect(result).toBe(
      "drop-shadow(1px 1px 0px #000000) drop-shadow(4px 4px 2px rgba(0,0,0,0.5))",
    );
  });
});

describe("buildTextLayerTypography", () => {
  it("複数行・中央寄せでも本文とストロークで同じ組版スタイルを使う", () => {
    const stroke: TextStroke = { color: "#ff0000", width: 5 };
    const typography = buildTextLayerTypography(baseOverlay);
    const typographyKeys = Object.keys(typography) as (keyof typeof typography)[];
    const bodyStyle = buildTextBodyLayerStyle(baseOverlay, 1, "none", "transparent");
    const strokeStyle = buildStrokeLayerStyle(baseOverlay, stroke, 0);

    expect(typography).toEqual({
      ...TEXT_LAYER_TYPOGRAPHY,
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      textAlign: "center",
      padding: DEFAULT_TEXT_BOX_PADDING,
    });
    expect(typography.whiteSpace).toBe("pre");
    for (const property of typographyKeys)
      expect(strokeStyle[property]).toBe(bodyStyle[property]);
  });

  it("右寄せとプレビュー用スケール済み fontSize を同じ組版スタイルに反映する", () => {
    const overlay: TextOverlayStyle = {
      ...baseOverlay,
      textAlign: "right",
      fontSize: 128,
    };
    const scaledFontSize = 64;
    const typography = buildTextLayerTypography(overlay, scaledFontSize);
    const typographyKeys = Object.keys(typography) as (keyof typeof typography)[];
    const strokeStyle = buildStrokeLayerStyle(overlay, { color: "#000000", width: 3 }, 0, scaledFontSize);
    const bodyStyle = buildTextBodyLayerStyle(overlay, 1, "none", "transparent", scaledFontSize);

    expect(typography.fontSize).toBe(scaledFontSize);
    for (const property of typographyKeys)
      expect(strokeStyle[property]).toBe(bodyStyle[property]);
  });
});

describe("buildStrokeLayerStyle", () => {
  it("正しいスタイルオブジェクトを返す", () => {
    const stroke: TextStroke = { color: "#ff0000", width: 5 };
    const style = buildStrokeLayerStyle(baseOverlay, stroke, 0);

    expect(style.position).toBe("absolute");
    expect(style.fontSize).toBe(48);
    expect(style.fontFamily).toBe("Inter, sans-serif");
    expect(style.fontWeight).toBe("bold");
    expect(style.color).toBe("#ff0000");
    expect(style.WebkitTextStroke).toBe("5px #ff0000");
    expect(style.paintOrder).toBe("stroke fill");
    expect(style.zIndex).toBe(0);
    expect(style.pointerEvents).toBe("none");
  });

  it("zIndex が引数の値を反映する", () => {
    const stroke: TextStroke = { color: "#000000", width: 3 };
    const style = buildStrokeLayerStyle(baseOverlay, stroke, 5);
    expect(style.zIndex).toBe(5);
  });

  it("backgroundPaddingX/Y 指定時、本文と同じ px padding を使う", () => {
    const stroke: TextStroke = { color: "#000000", width: 3 };
    const overlay: TextOverlayStyle = { ...baseOverlay, backgroundPaddingX: 24, backgroundPaddingY: 12 };
    const strokeStyle = buildStrokeLayerStyle(overlay, stroke, 0);
    const bodyStyle = buildTextBodyLayerStyle(overlay, 1, "none", "transparent");

    expect(strokeStyle.padding).toBe(getTextBoxPadding(overlay));
    expect(strokeStyle.padding).toBe(bodyStyle.padding);
  });
});

describe("getTextBoxPadding", () => {
  it("backgroundPaddingX/Y 未指定のとき従来の em padding を返す", () => {
    expect(getTextBoxPadding(baseOverlay)).toBe(DEFAULT_TEXT_BOX_PADDING);
  });

  it("backgroundPaddingX/Y が指定されているとき px padding (縦 横 の順) を返す", () => {
    expect(getTextBoxPadding({
      ...baseOverlay,
      backgroundPaddingX: 32,
      backgroundPaddingY: 16,
    })).toBe("16px 32px");
  });

  it("scale が指定されているとき px 値をスケールする（プレビュー表示用）", () => {
    expect(getTextBoxPadding({
      ...baseOverlay,
      backgroundPaddingX: 32,
      backgroundPaddingY: 16,
    }, 0.5)).toBe("8px 16px");
  });

  it("backgroundPaddingX/Y 未指定のときは scale を無視し em padding を返す", () => {
    expect(getTextBoxPadding(baseOverlay, 0.5)).toBe(DEFAULT_TEXT_BOX_PADDING);
  });

  it("X のみ指定時、Y は fontSize * 0.25 のデフォルトを使う", () => {
    // baseOverlay.fontSize = 48 → Y デフォルト = 12px
    expect(getTextBoxPadding({ ...baseOverlay, backgroundPaddingX: 40 })).toBe("12px 40px");
  });

  it("Y のみ指定時、X は fontSize * 0.5 のデフォルトを使う", () => {
    // baseOverlay.fontSize = 48 → X デフォルト = 24px
    expect(getTextBoxPadding({ ...baseOverlay, backgroundPaddingY: 8 })).toBe("8px 24px");
  });

  it("片軸指定時も scale が両軸に適用される", () => {
    expect(getTextBoxPadding({ ...baseOverlay, backgroundPaddingX: 40 }, 0.5)).toBe("6px 20px");
  });
});
