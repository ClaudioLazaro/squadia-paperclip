import { squadiaApi } from "@/api/squadia";

/** Resolve relative SquadIA URLs against the current app origin. */
export function absoluteHttpUrl(url: string): string {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (typeof window === "undefined") return url;
  try {
    return new URL(url, window.location.origin).toString();
  } catch {
    return url;
  }
}

/**
 * Open an http(s) URL in the operating system's default browser.
 * Uses the SquadIA shell endpoint (xdg-open / open / cmd start), falling back
 * to a regular new tab when the endpoint is unavailable (e.g. browser dev mode).
 */
export async function openUrlInDefaultBrowser(url: string): Promise<boolean> {
  const absolute = absoluteHttpUrl(url);
  if (!/^https?:\/\//i.test(absolute)) return false;
  try {
    await squadiaApi.openExternalUrl(absolute);
    return true;
  } catch {
    try {
      return Boolean(window.open(absolute, "_blank", "noopener,noreferrer"));
    } catch {
      return false;
    }
  }
}
