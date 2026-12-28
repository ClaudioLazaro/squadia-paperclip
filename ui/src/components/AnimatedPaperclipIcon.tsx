import type { SVGProps } from "react";
import { cn } from "../lib/utils";
import { useBlockingPageGate } from "../hooks/usePageContentReady";

/**
 * SquadIA loading mark. Keeps the historical component name so every loading
 * surface picks up the branded symbol from one place.
 */
export function AnimatedPaperclipIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 128 128"
      className={cn("squadia-loading-symbol", className)}
      aria-hidden="true"
      {...props}
    >
      <defs>
        <linearGradient
          id="squadia-loading-brand"
          gradientUnits="userSpaceOnUse"
          x1="18"
          y1="12"
          x2="83"
          y2="95"
        >
          <stop stopColor="#59E4EA" />
          <stop offset=".52" stopColor="#5C94F2" />
          <stop offset="1" stopColor="#A36AF1" />
        </linearGradient>
      </defs>
      <g transform="translate(14 9)" fill="url(#squadia-loading-brand)">
        <g
          stroke="url(#squadia-loading-brand)"
          strokeWidth="5.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d="M85 32 50 12 15 32 15 51 50 72 67 62 37 44 50 36" />
          <path d="M50 36 85 56 85 76 50 95 15 76" />
        </g>
        <circle cx="50" cy="12" r="6.5" />
        <circle cx="15" cy="32" r="6.5" />
        <circle cx="85" cy="32" r="6.5" />
        <circle cx="50" cy="36" r="6.5" />
        <circle cx="50" cy="72" r="6.5" />
        <circle cx="85" cy="76" r="6.5" />
        <circle cx="50" cy="95" r="6.5" />
        <circle cx="15" cy="76" r="6.5" />
      </g>
    </svg>
  );
}

/** Full-page loading state: a large, centered SquadIA symbol. */
export function PaperclipLoading({ className }: { className?: string }) {
  // While a full-page loading state is on screen the page has not loaded.
  useBlockingPageGate();
  return (
    <div
      role="status"
      className={cn("flex min-h-dvh w-full items-center justify-center", className)}
    >
      <AnimatedPaperclipIcon className="h-24 w-24" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
