"use client";

import type { PixelCrop } from "react-image-crop";
import { useCallback, useRef, useState } from "react";
import ReactCrop, {
  centerCrop,
  convertToPixelCrop,
  makeAspectCrop,

} from "react-image-crop";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getCroppedImageBlob } from "./getCroppedImage";
import "react-image-crop/dist/ReactCrop.css";

type AvatarCropDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCropComplete: (blob: Blob) => void
};

function onSelectFile(e: React.ChangeEvent<HTMLInputElement>) {
  const file = e.target.files?.[0];
  return file ?? null;
}

export function AvatarCropDialog({
  open,
  onOpenChange,
  onCropComplete,
}: AvatarCropDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<PixelCrop | undefined>(undefined);
  const imgRef = useRef<HTMLImageElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClose = useCallback(() => {
    onOpenChange(false);
    if (imageSrc) {
      URL.revokeObjectURL(imageSrc);
    }
    setFile(null);
    setImageSrc(null);
    setCrop(undefined);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }, [onOpenChange, imageSrc]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const next = onSelectFile(e);
    if (!next)
      return;
    if (imageSrc)
      URL.revokeObjectURL(imageSrc);
    setFile(next);
    setImageSrc(URL.createObjectURL(next));
    setCrop(undefined);
  }, [imageSrc]);

  const onImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget;
    const pixelCrop = convertToPixelCrop(
      centerCrop(
        makeAspectCrop({ unit: "%", width: 90 }, 1, width, height),
        width,
        height,
      ),
      width,
      height,
    );
    setCrop(pixelCrop);
  }, []);

  const handleApply = useCallback(async () => {
    if (!imgRef.current || !crop || !file)
      return;
    try {
      const blob = await getCroppedImageBlob(
        imgRef.current,
        crop,
        file.type === "image/png" ? "image/png" : "image/jpeg",
      );
      onCropComplete(blob);
      handleClose();
    }
    catch {
      // Crop 失敗時は dialog を開いたまま残し、UI 側で再操作させる。
      // 出力先がない console.error を残しても本番ビルドではノイズになるだけ
      // なので捨てる（必要なら error toast を呼ぶ層に置き換える）。
    }
  }, [crop, file, onCropComplete, handleClose]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next)
        handleClose();
      else onOpenChange(true);
    },
    [handleClose, onOpenChange],
  );

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-hidden
        onChange={handleFileChange}
      />
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>アバター画像をトリミング</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!imageSrc && (
              <div className="flex flex-col items-center gap-2 py-8">
                <p className="text-sm text-muted-foreground">
                  画像を選択してください（JPEG / PNG / WebP）
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => inputRef.current?.click()}
                >
                  ファイルを選択
                </Button>
              </div>
            )}
            {imageSrc && (
              <div className="flex max-h-[60vh] justify-center overflow-auto rounded-md border bg-muted/30 p-2">
                <ReactCrop
                  crop={crop}
                  onChange={c => setCrop(c)}
                  aspect={1}
                  circularCrop
                  className="max-h-[50vh] max-w-full"
                >
                  {/* ReactCrop は ref / naturalWidth が必要なため img を使用 */}
                  {/* eslint-disable-next-line next/no-img-element */}
                  <img
                    ref={imgRef}
                    src={imageSrc}
                    alt=""
                    style={{ maxHeight: "50vh", width: "auto" }}
                    onLoad={onImageLoad}
                  />
                </ReactCrop>
              </div>
            )}
          </div>
          <DialogFooter>
            {imageSrc && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => inputRef.current?.click()}
                >
                  別の画像を選択
                </Button>
                <Button type="button" variant="primaryAction" onClick={handleApply}>
                  適用
                </Button>
              </>
            )}
            {!imageSrc && (
              <Button type="button" variant="outline" onClick={handleClose}>
                キャンセル
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
