import { useState } from "react";
import { ChevronRight, Globe } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/context/SidebarContext";
import { setLanguage, useTranslation } from "@/i18n";
import { SELECTABLE_LOCALES, normalizeLocale } from "@/i18n/app";
import { cn } from "@/lib/utils";

/** Compact account-menu row that switches the interface language. */
export function LanguageMenu({
  className,
  onAfterChange,
}: {
  className?: string;
  onAfterChange?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { isMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const current = normalizeLocale(i18n.resolvedLanguage ?? i18n.language) ?? "en";
  const currentOption = SELECTABLE_LOCALES.find((locale) => locale.code === current);

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={t("account.language")}
        className={cn(
          "flex h-(--profile-popover-row-height) w-full items-center gap-(--profile-popover-row-gap) rounded-lg px-2.5 text-left text-(length:--text-compact) font-medium leading-(--profile-popover-label-line-height) text-foreground transition-colors hover:bg-accent data-[state=open]:bg-accent",
          className,
        )}
      >
        <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
          <Globe className="size-4" />
        </span>
        <span className="min-w-0 flex-1 truncate">{t("account.language")}</span>
        <span className="shrink-0 text-(length:--text-nano) font-semibold uppercase text-muted-foreground">
          {currentOption?.shortLabel}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={t("account.language")}
        side={isMobile ? "top" : "right"}
        align="start"
        sideOffset={6}
        alignOffset={-6}
        className="w-(--flyout-width) rounded-xl border-border p-0 shadow-(--shadow-profile-popover)"
      >
        <DropdownMenuRadioGroup className="flex flex-col gap-0.5 p-2.5" value={current}>
          {SELECTABLE_LOCALES.map(({ code, label, shortLabel }) => (
            <DropdownMenuRadioItem
              key={code}
              value={code}
              trailingCheck
              className="h-(--profile-popover-row-height) gap-(--profile-popover-row-gap) rounded-lg pl-2.5 text-(length:--text-compact) font-medium leading-(--profile-popover-label-line-height) pointer-coarse:min-h-11"
              onSelect={() => {
                void setLanguage(code);
                setOpen(false);
                onAfterChange?.();
              }}
            >
              <span className="flex size-5 shrink-0 items-center justify-center text-(length:--text-nano) font-semibold text-muted-foreground">
                {shortLabel}
              </span>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
