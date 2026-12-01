"use client";

import { FlaskConical } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/ui/ThemeProvider";
import { HeaderThemeSwitch } from "@/ui/settings/HeaderThemeSwitch";
import { BrandMark } from "./BrandMark";
import { Badge } from "./primitives";

/**
 * The workspace name, with a visible "Sandbox" badge and the mock-rails
 * note when it's the public sandbox (UI-1, UI-21).
 */
export function WorkspaceHeader({ workspace, account }: { workspace: { name: string; isSandbox: boolean } | null; account?: ReactNode }) {
  const { t } = useCopy();
  return (
    <header className="mb-6 flex flex-col gap-2 border-b border-border pb-4">
      {/* UI-28: the sidebar, and the brand in it, is hidden below md. */}
      <Link href="/" className="brand flex items-center gap-2 self-start text-lg font-semibold md:hidden">
        <BrandMark className="size-7 shrink-0" />
        {t("app.name")}
      </Link>
      {/* UI-33: two rows. The tagline and the switch, then the workspace and its note. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* UI-27: what AgentVault is, for a visitor arriving from anywhere. */}
        <p className="min-w-0 text-sm font-medium">{t("app.tagline")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <HeaderThemeSwitch />
          {account ? <div className="md:hidden">{account}</div> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {/* The sandbox's stored name is a timestamp; people see a plain label, and the name stays in the tooltip. */}
        <span className="truncate text-text-muted" title={workspace?.name}>
          {workspace ? (workspace.isSandbox ? t("workspace.publicName") : workspace.name) : t("workspace.none")}
        </span>
        {workspace?.isSandbox ? (
          <>
            <Badge tone="hold">
              <FlaskConical aria-hidden="true" className="size-3" />
              {t("workspace.sandbox")}
            </Badge>
            {/* UI-21, UI-33: visible text, never hover-only: nothing here moves real money. */}
            <p className="text-xs text-text-muted" role="note">
              {t("workspace.sandboxNote")}
            </p>
          </>
        ) : null}
      </div>
    </header>
  );
}
