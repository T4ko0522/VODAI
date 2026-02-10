import type { PixelCrop } from "react-image-crop";

/**
 * 画像要素とピクセル crop からトリミング済み Blob を生成する。
 * アバター用（正方形想定・回転なし）。
 */
export function getCroppedImageBlob(
  image: HTMLImageElement,
  crop: PixelCrop,
  mimeType: string = "image/jpeg",
  quality: number = 0.92,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;

    const sourceX = crop.x * scaleX;
    const sourceY = crop.y * scaleY;
    const sourceW = crop.width * scaleX;
    const sourceH = crop.height * scaleY;

    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(sourceW);
    canvas.height = Math.floor(sourceH);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Canvas 2d context not available"));
      return;
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      sourceX,
      sourceY,
      sourceW,
      sourceH, // source rect
      0,
      0,
      canvas.width,
      canvas.height, // dest rect
    );
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error("toBlob failed"))),
      mimeType,
      quality,
    );
  });
}
