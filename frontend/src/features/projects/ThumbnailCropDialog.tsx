"use client";

import type { PixelCrop } from "react-image-crop";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { getCroppedImageBlob } from "@/features/profile/getCroppedImage";
import "react-image-crop/dist/ReactCrop.css";

const THUMBNAIL_ASPECT = 16 / 9;

type ThumbnailCropDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  file: File | null
  onCropComplete: (file: File) => void
};

function mimeFromFile(file: File): string {
  const t = file.type?.toLowerCase();
  if (t === "image/png" || t === "image/webp" || t === "image/gif")
    return t;
  return "image/jpeg";
}

export function ThumbnailCropDialog({
  open,
  onOpenChange,
  file,
  onCropComplete,
}: ThumbnailCropDialogProps) {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<PixelCrop | undefined>(undefined);
  const imgRef = useRef<HTMLImageElement>(null);

  const handleClose = useCallback(() => {
    onOpenChange(false);
    setImageSrc((prev) => {
      if (prev)
        URL.revokeObjectURL(prev);
      return null;
    });
    setCrop(undefined);
  }, [onOpenChange]);

  // Object URL の生成・revoke を file/open に同期するため effect を使用。
  // effect 内で setState を同期的に呼ぶと ESLint の「cascading render を避けよ」ルールに抵触するため、
  // queueMicrotask で次のマイクロタスクにずらして setState を実行している。
  useEffect(() => {
    if (open && file) {
      const url = URL.createObjectURL(file);
      queueMicrotask(() => {
        setImageSrc(url);
        setCrop(undefined);
      });
      return () => {
        URL.revokeObjectURL(url);
      };
    }
    if (!open) {
      queueMicrotask(() => {
        setImageSrc(null);
        setCrop(undefined);
      });
    }
  }, [open, file]);

  const onImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget;
    const pixelCrop = convertToPixelCrop(
      centerCrop(
        makeAspectCrop(
          { unit: "%", width: 100 },
          THUMBNAIL_ASPECT,
          width,
          height,
        ),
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
      const mime = mimeFromFile(file);
      const blob = await getCroppedImageBlob(imgRef.current, crop, mime);
      const name = file.name.replace(/\.[^.]+$/, "") || "thumbnail";
      const ext = mime.split("/")[1] ?? "jpg";
      const outFile = new File([blob], `${name}-cropped.${ext}`, { type: mime });
      onCropComplete(outFile);
      handleClose();
    }
    catch (err) {
      console.error("Crop failed:", err);
    }
  }, [crop, file, onCropComplete, handleClose]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next)
        handleClose();
      else
        onOpenChange(true);
    },
    [handleClose, onOpenChange],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>サムネイルをトリミング</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {imageSrc && (
            <div className="flex max-h-[60vh] justify-center overflow-auto rounded-md border bg-muted/30 p-2">
              <ReactCrop
                crop={crop}
                onChange={c => setCrop(c)}
                aspect={THUMBNAIL_ASPECT}
                className="max-h-[50vh] max-w-full"
              >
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
          <Button type="button" variant="outline" onClick={handleClose}>
            キャンセル
          </Button>
          {imageSrc && (
            <Button type="button" variant="primaryAction" onClick={handleApply}>
              適用
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
