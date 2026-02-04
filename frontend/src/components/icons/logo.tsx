import Image from "next/image";
import { cn } from "@/lib/utils";

type LogoIconProps = {
  "className"?: string
  "aria-hidden"?: boolean
  "width"?: number
  "height"?: number
};

/**
 * VODAI ブランドロゴ。
 * frontend/public/icon.svg を使用する。
 */
export function LogoIcon({
  className,
  "aria-hidden": ariaHidden,
  width = 512,
  height = 512,
}: LogoIconProps) {
  return (
    <Image
      src="/icon.png"
      alt="VODAI"
      width={width}
      height={height}
      className={cn("shrink-0", className)}
      aria-hidden={ariaHidden}
    />
  );
}
