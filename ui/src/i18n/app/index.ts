import en from "./en.json";
import ptBR from "./pt-BR.json";
import es from "./es.json";

export type AppLocale = "en" | "pt-BR" | "es";

export const SELECTABLE_LOCALES: ReadonlyArray<{
  code: AppLocale;
  label: string;
  shortLabel: string;
}> = [
  { code: "en", label: "English", shortLabel: "EN" },
  { code: "pt-BR", label: "Português (Brasil)", shortLabel: "PT" },
  { code: "es", label: "Español", shortLabel: "ES" },
];

export const LOCALE_STORAGE_KEY = "paperclip.locale";

export const APP_LOCALE_MESSAGES: Record<AppLocale, Record<string, unknown>> = {
  en,
  "pt-BR": ptBR,
  es,
};

export function normalizeLocale(value: string | null | undefined): AppLocale | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "pt" || normalized.startsWith("pt-")) return "pt-BR";
  if (normalized === "es" || normalized.startsWith("es-")) return "es";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  return null;
}

export function resolveInitialLocale(): AppLocale {
  if (typeof window !== "undefined") {
    try {
      const stored = normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // Storage can be unavailable in restricted contexts.
    }
    const candidates: string[] = [
      ...(Array.isArray(window.navigator.languages) ? window.navigator.languages : []),
      window.navigator.language,
    ].filter((value): value is string => typeof value === "string" && value.length > 0);
    for (const candidate of candidates) {
      const locale = normalizeLocale(candidate);
      if (locale) return locale;
    }
  }
  return "en";
}

export function applyDocumentLanguage(locale: AppLocale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
  document.documentElement.dir = "ltr";
}
