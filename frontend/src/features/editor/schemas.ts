import { z } from "zod";
import { BACKGROUND_PADDING_LIMITS, FONT_SIZE_LIMITS } from "./constants";

// ---------------------------------------------------------------------------
// TextStroke
// ---------------------------------------------------------------------------

export const textStrokeSchema = z.object({
  color: z.string(),
  width: z.number().min(0).max(20),
});

export type TextStroke = z.infer<typeof textStrokeSchema>;

export const DEFAULT_TEXT_STROKE: TextStroke = { color: "#000000", width: 3 };

// ---------------------------------------------------------------------------
// TextDropShadow
// ---------------------------------------------------------------------------

export const textDropShadowSchema = z.object({
  color: z.string(),
  offsetX: z.number().min(-100).max(100),
  offsetY: z.number().min(-100).max(100),
  blur: z.number().min(0).max(50),
});

export type TextDropShadow = z.infer<typeof textDropShadowSchema>;

export const DEFAULT_DROP_SHADOW: TextDropShadow = { color: "#000000", offsetX: 2, offsetY: 2, blur: 2 };

// ---------------------------------------------------------------------------
// TextOverlayStyle
// ---------------------------------------------------------------------------

export const textOverlayPositionSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

const fontWeightSchema = z.union([
  z.enum(["normal", "bold", "bolder", "lighter"]),
  z.number(),
]);

const enterAnimationSchema = z.enum(["none", "fade-in", "slide-up", "slide-down", "typewriter"]);
const exitAnimationSchema = z.enum(["none", "fade-out", "slide-up", "slide-down"]);

export const animationConfigSchema = z.object({
  enter: enterAnimationSchema,
  enterDuration: z.number().min(0.1).max(3.0),
  exit: exitAnimationSchema,
  exitDuration: z.number().min(0.1).max(3.0),
});

export type AnimationConfig = z.infer<typeof animationConfigSchema>;

export const DEFAULT_ANIMATION: AnimationConfig = {
  enter: "none",
  enterDuration: 0.5,
  exit: "none",
  exitDuration: 0.5,
};

export const textOverlayStyleSchema = z.object({
  text: z.string(),
  fontSize: z.number().min(FONT_SIZE_LIMITS.MIN).max(FONT_SIZE_LIMITS.MAX),
  fontFamily: z.string(),
  fontWeight: fontWeightSchema,
  color: z.string(),
  backgroundColor: z.string(),
  backgroundOpacity: z.number().min(0).max(100),
  backgroundPaddingX: z.number().min(BACKGROUND_PADDING_LIMITS.MIN).max(BACKGROUND_PADDING_LIMITS.MAX).optional(),
  backgroundPaddingY: z.number().min(BACKGROUND_PADDING_LIMITS.MIN).max(BACKGROUND_PADDING_LIMITS.MAX).optional(),
  textAlign: z.enum(["left", "center", "right"]),
  position: textOverlayPositionSchema,
  rotation: z.number().optional(),
  textShadow: z.string().optional(),
  strokes: z.array(textStrokeSchema).optional(),
  dropShadows: z.array(textDropShadowSchema).optional(),
  animation: animationConfigSchema,
});

export type TextOverlayStyle = z.infer<typeof textOverlayStyleSchema>;
