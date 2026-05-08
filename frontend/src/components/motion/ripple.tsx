"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type RippleItem = {
  id: number
  x: number
  y: number
  size: number
};

type RippleProps = React.ComponentProps<"div"> & {
  /** 波紋の色。Tailwind の色クラス（例: bg-primary/30）。デフォルトは currentColor で 20% 不透明度 */
  rippleClassName?: string
  /** 波紋が広がる最大サイズの倍率。1 = 要素の対角線相当 */
  rippleScale?: number
};

const Ripple = React.forwardRef<HTMLDivElement, RippleProps>(
  (
    {
      className,
      rippleClassName,
      rippleScale = 2,
      children,
      onClick,
      ...props
    },
    ref,
  ) => {
    const innerRef = React.useRef<HTMLDivElement>(null);
    const [ripples, setRipples] = React.useState<RippleItem[]>([]);
    const nextIdRef = React.useRef(0);

    const setRef = React.useCallback(
      (el: HTMLDivElement | null) => {
        (innerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        if (typeof ref === "function")
          ref(el);
        else if (ref)
          (ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
      },
      [ref],
    );

    const handleClick = React.useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        onClick?.(e);
        const el = innerRef.current;
        if (!el)
          return;
        const rect = el.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const size
          = Math.max(rect.width, rect.height) * (rippleScale * Math.SQRT2);
        const id = nextIdRef.current++;
        setRipples(prev => [...prev, { id, x, y, size }]);
        setTimeout(() => {
          setRipples(prev => prev.filter(r => r.id !== id));
        }, 600);
      },
      [onClick, rippleScale],
    );

    return (
      <div
        ref={setRef}
        className={cn("relative overflow-hidden", className)}
        onClick={handleClick}
        {...props}
      >
        {children}
        {ripples.map(({ id, x, y, size }) => (
          <span
            key={id}
            className={cn(
              "pointer-events-none absolute rounded-full",
              rippleClassName ?? "bg-current opacity-20",
            )}
            style={{
              left: x,
              top: y,
              width: size,
              height: size,
              transform: "translate(-50%, -50%) scale(0)",
              animation: "ripple 0.6s ease-out forwards",
            }}
            aria-hidden
          />
        ))}
      </div>
    );
  },
);
Ripple.displayName = "Ripple";

export { Ripple, type RippleProps };
