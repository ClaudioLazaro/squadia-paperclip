/**
 * Structured errors for Creative Engine tools.
 *
 * Tool handlers translate these into JSON payloads with a stable `code` and
 * actionable `details` so agents can recover (install a component, ask for
 * consent, retry with different parameters) instead of parsing prose.
 */
export class CreativeError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "CreativeError";
    this.code = code;
    this.details = details;
  }
}

export function errorCodeOf(err: unknown): string {
  if (err instanceof CreativeError) return err.code;
  if (err && typeof err === "object" && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code) return code;
  }
  return "creative_error";
}

export function errorMessageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function serializeError(err: unknown): {
  code: string;
  message: string;
  details: Record<string, unknown>;
} {
  return {
    code: errorCodeOf(err),
    message: errorMessageOf(err),
    details: err instanceof CreativeError ? err.details : {},
  };
}
