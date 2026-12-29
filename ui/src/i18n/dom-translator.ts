import { i18n } from "@/i18n";
import { APP_LOCALE_MESSAGES, normalizeLocale, type AppLocale } from "@/i18n/app";
import { SQUADIA_TEXT } from "./squadia-text";
import ptBR from "@/i18n/auto/pt-BR.json";
import es from "@/i18n/auto/es.json";

type Dictionary = Record<string, string>;

const TRANSLATABLE_ATTRIBUTES = ["placeholder", "title", "aria-label"] as const;
const SKIP_SELECTOR =
  "code, pre, script, style, textarea, [contenteditable='true'], [contenteditable=''], [translate='no'], [data-no-translate], .prose, .paperclip-mdxeditor";

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function normalizeDictionary(raw: Dictionary): Dictionary {
  const normalized: Dictionary = {};
  for (const [source, translation] of Object.entries(raw)) {
    const key = decodeEntities(source).replace(/\s+/g, " ").trim();
    if (key && typeof translation === "string" && translation.length > 0) normalized[key] = translation;
  }
  return normalized;
}

const rawDictionaries: Record<"pt-BR" | "es", Dictionary> = {
  "pt-BR": normalizeDictionary(ptBR as Dictionary),
  es: normalizeDictionary(es as Dictionary),
};

function flattenValues(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    const key = value.replace(/\s+/g, " ").trim();
    if (key) out.add(key);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) flattenValues(child, out);
  }
}

// Values already rendered by the explicit i18n hooks (app bundles + SquadIA
// source-text dictionary). The DOM fallback must never translate these again
// (for example the Spanish "Chat" or "Plugins" labels that match English).
const curatedValues: Record<AppLocale, Set<string>> = {
  en: new Set(),
  "pt-BR": new Set(),
  es: new Set(),
};
for (const locale of ["en", "pt-BR", "es"] as const) {
  flattenValues(APP_LOCALE_MESSAGES[locale], curatedValues[locale]);
}
for (const entry of Object.values(SQUADIA_TEXT)) {
  curatedValues.en.add(entry.en.replace(/\s+/g, " ").trim());
  curatedValues.es.add(entry.es.replace(/\s+/g, " ").trim());
}
let activeLocale: AppLocale = "en";

function dictionaryFor(locale: AppLocale): Dictionary | null {
  return locale === "en" ? null : rawDictionaries[locale];
}

function lookup(raw: string, dict: Dictionary): string | null {
  const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return null;
  const [, leading, body, trailing] = match;
  const key = body.replace(/\s+/g, " ").trim();
  if (!key || key.length > 220) return null;
  const translated = dict[key];
  if (!translated || translated === key) return null;
  return `${leading}${translated}${trailing}`;
}

function isSkipped(element: Element | null): boolean {
  return Boolean(element?.closest(SKIP_SELECTOR));
}

const textOriginals = new WeakMap<Text, string>();
const textApplied = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Map<string, { source: string; applied: string }>>();

function applyTextNode(node: Text, dict: Dictionary | null): void {
  const current = node.nodeValue ?? "";
  let original = textOriginals.get(node);
  const applied = textApplied.get(node);
  if (original === undefined || applied === undefined || current !== applied) {
    original = current;
    textOriginals.set(node, original);
  }
  if (!dict) {
    if (current !== original) node.nodeValue = original;
    textApplied.delete(node);
    return;
  }
  if (isSkipped(node.parentElement)) return;
  const normalizedKey = original.replace(/\s+/g, " ").trim();
  if (curatedValues[activeLocale]?.has(normalizedKey)) {
    if (current !== original) node.nodeValue = original;
    textApplied.delete(node);
    return;
  }
  const translated = lookup(original, dict) ?? original;
  if (current !== translated) node.nodeValue = translated;
  if (translated !== original) textApplied.set(node, translated);
  else textApplied.delete(node);
}

function applyAttribute(element: Element, attr: string, dict: Dictionary | null): void {
  const current = element.getAttribute(attr);
  if (current === null) return;
  let entries = attrOriginals.get(element);
  if (!entries) {
    entries = new Map();
    attrOriginals.set(element, entries);
  }
  let entry = entries.get(attr);
  if (!entry || current !== entry.applied) {
    entry = { source: current, applied: current };
    entries.set(attr, entry);
  }
  if (!dict) {
    if (current !== entry.source) element.setAttribute(attr, entry.source);
    entry.applied = entry.source;
    return;
  }
  if (isSkipped(element)) return;
  const translated = lookup(entry.source, dict) ?? entry.source;
  if (current !== translated) element.setAttribute(attr, translated);
  entry.applied = translated;
}

function applySubtree(root: Node, dict: Dictionary | null): void {
  if (root.nodeType === Node.TEXT_NODE) {
    applyTextNode(root as Text, dict);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  const element = root.nodeType === Node.ELEMENT_NODE ? (root as Element) : null;
  if (element) {
    for (const attr of TRANSLATABLE_ATTRIBUTES) applyAttribute(element, attr, dict);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) applyTextNode(node as Text, dict);
    else if (node.nodeType === Node.ELEMENT_NODE) {
      for (const attr of TRANSLATABLE_ATTRIBUTES) applyAttribute(node as Element, attr, dict);
    }
    node = walker.nextNode();
  }
}

/**
 * Runtime translation fallback for the remaining Paperclip admin surfaces
 * that do not call useTranslation yet. Strings explicitly localized by the
 * i18n hooks are already in the target language and pass through untouched.
 */
export function installDomTranslator(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const flag = window as unknown as { __squadiaDomTranslatorInstalled?: boolean };
  if (flag.__squadiaDomTranslatorInstalled) return;
  flag.__squadiaDomTranslatorInstalled = true;

  let locale: AppLocale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language) ?? "en";
  activeLocale = locale;
  let scheduled = false;
  const pending = new Set<Node>();

  function flush() {
    scheduled = false;
    if (!document.body) return;
    const dict = dictionaryFor(locale);
    if (pending.size === 0) return;
    const nodes = [...pending];
    pending.clear();
    for (const node of nodes) {
      if (node.isConnected) applySubtree(node, dict);
    }
  }

  function schedule(node: Node) {
    pending.add(node);
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(flush);
  }

  function applyAll() {
    if (document.body) applySubtree(document.body, dictionaryFor(locale));
  }

  const observer = new MutationObserver((mutations) => {
    if (!document.body) return;
    for (const mutation of mutations) {
      if (mutation.type === "childList") {
        mutation.addedNodes.forEach((node) => schedule(node));
      } else if (mutation.type === "characterData") {
        const target = mutation.target;
        if (target.nodeType === Node.TEXT_NODE) {
          // React or the translator itself updated text; evaluate now.
          applyTextNode(target as Text, dictionaryFor(locale));
        }
      } else if (mutation.type === "attributes" && mutation.attributeName) {
        const target = mutation.target;
        if (target.nodeType === Node.ELEMENT_NODE && (TRANSLATABLE_ATTRIBUTES as readonly string[]).includes(mutation.attributeName)) {
          applyAttribute(target as Element, mutation.attributeName, dictionaryFor(locale));
        }
      }
    }
  });

  const start = () => {
    if (!document.body) return;
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRIBUTES],
    });
    applyAll();
  };

  i18n.on("languageChanged", (language) => {
    locale = normalizeLocale(language) ?? "en";
    activeLocale = locale;
    applyAll();
  });

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}
