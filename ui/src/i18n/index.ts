import i18n, { type InitOptions, type Resource, type TOptions } from "i18next";
import { initReactI18next, useTranslation as useReactI18nextTranslation } from "react-i18next";

import { DEFAULT_LOCALE, i18nextResources, supportedLocales } from "./locales";
import {
  APP_LOCALE_MESSAGES,
  LOCALE_STORAGE_KEY,
  applyDocumentLanguage,
  normalizeLocale,
  resolveInitialLocale,
  type AppLocale,
} from "./app";

type Messages = Record<string, unknown>;

function isPlainObject(value: unknown): value is Messages {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base: Messages, extra: Messages): Messages {
  const merged: Messages = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const current = merged[key];
    merged[key] =
      isPlainObject(current) && isPlainObject(value) ? deepMerge(current, value) : value;
  }
  return merged;
}

function buildResources(): Resource {
  const resources: Resource = { ...i18nextResources };
  for (const [locale, messages] of Object.entries(APP_LOCALE_MESSAGES)) {
    const existing = resources[locale]?.translation;
    resources[locale] = {
      translation: deepMerge(isPlainObject(existing) ? existing : {}, messages as Messages),
    };
  }
  return resources;
}

const initialLocale = resolveInitialLocale();

const i18nextOptions: InitOptions = {
  resources: buildResources(),
  lng: initialLocale,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: supportedLocales,
  defaultNS: "translation",
  interpolation: { escapeValue: false },
  returnObjects: false,
  initAsync: false,
};

void i18n.use(initReactI18next).init(i18nextOptions).catch((error: unknown) => {
  console.error("Failed to initialize i18next", error);
});

i18n.on("languageChanged", (language) => {
  applyDocumentLanguage(normalizeLocale(language) ?? "en");
});
applyDocumentLanguage(initialLocale);

export function t(key: string, options: TOptions = {}) {
  return i18n.t(key, options);
}

/** Switches the UI language immediately and persists the user's choice. */
export function setLanguage(locale: AppLocale) {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be unavailable in restricted contexts.
  }
  return i18n.changeLanguage(locale);
}

export const useTranslation = useReactI18nextTranslation;
export { i18n };
