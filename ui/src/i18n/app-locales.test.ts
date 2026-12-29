import { describe, expect, it } from "vitest";
import en from "./app/en.json";
import ptBR from "./app/pt-BR.json";
import es from "./app/es.json";
import { SQUADIA_TEXT } from "./squadia-text";

function flatten(value: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (typeof value === "string") {
    out[prefix] = value;
    return out;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  }
  return out;
}

function placeholders(value: string): string[] {
  return Array.from(value.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort();
}

describe("app locale bundles", () => {
  it("keeps keys and interpolation placeholders in sync across en, pt-BR and es", () => {
    const reference = flatten(en);
    for (const [locale, messages] of [["pt-BR", ptBR], ["es", es]] as const) {
      const candidate = flatten(messages);
      expect(Object.keys(candidate).sort(), locale).toEqual(Object.keys(reference).sort());
      for (const key of Object.keys(reference)) {
        expect(placeholders(candidate[key]!), `${locale}:${key}`).toEqual(placeholders(reference[key]!));
      }
    }
  });

  it("keeps SquadIA source-text translations complete and placeholder-compatible", () => {
    for (const [source, entry] of Object.entries(SQUADIA_TEXT)) {
      expect(entry.en.length, source).toBeGreaterThan(0);
      expect(entry.es.length, source).toBeGreaterThan(0);
      expect(placeholders(entry.en), source).toEqual(placeholders(source));
      expect(placeholders(entry.es), source).toEqual(placeholders(source));
    }
  });
});
