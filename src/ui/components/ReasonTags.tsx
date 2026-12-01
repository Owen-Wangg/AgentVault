"use client";

import { useCopy } from "@/ui/ThemeProvider";
import { cn } from "./primitives";

/**
 * Reason codes as short labels, for views that list many decisions
 * (UI-34). Each chip shows the label; the full sentence is its hover
 * text and its screen-reader text, so nothing is lost for either.
 */
export function ReasonTags({ codes, className }: { codes: readonly string[]; className?: string }) {
  const { reasonText, reasonTag } = useCopy();
  return (
    <ul className={cn("flex flex-wrap gap-1", className)}>
      {codes.map((code) => (
        <li key={code} title={reasonText(code)} className="rounded border border-border bg-surface-muted px-1.5 py-0.5 text-xs leading-tight text-text">
          <span aria-hidden="true">{reasonTag(code)}</span>
          <span className="sr-only">{reasonText(code)}</span>
        </li>
      ))}
    </ul>
  );
}
