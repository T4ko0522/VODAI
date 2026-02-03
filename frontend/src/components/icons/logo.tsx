import { cn } from "@/lib/utils";

type LogoIconProps = {
  "className"?: string
  "aria-hidden"?: boolean
};

/**
 * VODAI ブランドロゴ。
 * 差し替え時はこのファイルの SVG を変更する。
 */
export function LogoIcon({ className, "aria-hidden": ariaHidden }: LogoIconProps) {
  return (
    <svg
      className={cn("shrink-0 text-primary", className)}
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={ariaHidden}
    >
      <title>VODAI</title>
      <polygon points="23 7 16 12 23 17 23 7" />
      <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
    </svg>
  );
}
