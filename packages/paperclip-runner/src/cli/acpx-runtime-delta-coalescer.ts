/**
 * Coalesces adjacent provider text/reasoning deltas before they cross the
 * sidecar stdout boundary.
 *
 * A reasoning model can emit hundreds of tiny `runtime.event` frames per
 * second. Every frame is a durable PRP event downstream, so preserving each
 * token-sized delta turns a normal reasoning burst into a database/outbox
 * flood and, under backpressure, can fill the sidecar output buffer and abort
 * the provider turn. Adjacent deltas of the same stream are semantically one
 * text segment; combining them in a short bounded window keeps the stream's
 * text intact, preserves ordering at every boundary event, and cuts event
 * volume by orders of magnitude.
 */

export const ACPX_RUNTIME_DELTA_COALESCE_INTERVAL_MS = 150;
export const ACPX_RUNTIME_DELTA_COALESCE_MAX_CHARS = 8 * 1024;

type RuntimeDeltaPayload = Record<string, unknown> & {
  type: "text_delta" | "thinking";
  text: string;
  stream?: unknown;
  tag?: unknown;
  messageId?: unknown;
};

const COALESCIBLE_KEYS = new Set([
  "type",
  "text",
  "stream",
  "tag",
  "messageId",
]);

interface PendingDelta {
  readonly key: string;
  readonly turnId: string | null;
  readonly payload: RuntimeDeltaPayload;
  text: string;
}

export interface AcpxRuntimeDeltaCoalescerOptions {
  /** Writes one aggregated runtime.event frame. Called synchronously. */
  emitFrame: (payload: RuntimeDeltaPayload, turnId: string | null) => boolean;
  flushIntervalMs?: number;
  maxChars?: number;
  /** Test seam; defaults to global setTimeout/clearTimeout. */
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}

export interface AcpxRuntimeDeltaCoalescer {
  /**
   * Buffers an eligible delta and returns true. Returns false when the event
   * is not a coalescible delta; the caller must then emit it normally (after
   * flushing pending text first).
   */
  accept(payload: Record<string, unknown>, turnId: string | null): boolean;
  /** Emits any buffered text now, preserving frame order. */
  flush(): void;
  /** Drops buffered text without emitting it (shutdown/error path). */
  dispose(): void;
  pendingChars(): number;
}

export function isCoalescibleRuntimeDelta(
  payload: unknown,
): payload is RuntimeDeltaPayload {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return false;
  }
  const record = payload as Record<string, unknown>;
  if (record.type !== "text_delta" && record.type !== "thinking") return false;
  if (typeof record.text !== "string") return false;
  // Boundary/history markers are protocol boundaries, never mergeable text.
  if (Object.keys(record).some((key) => !COALESCIBLE_KEYS.has(key))) {
    return false;
  }
  if (record.tag !== undefined && record.tag !== null) return false;
  if (
    record.stream !== undefined &&
    record.stream !== null &&
    typeof record.stream !== "string"
  ) {
    return false;
  }
  if (
    record.messageId !== undefined &&
    record.messageId !== null &&
    typeof record.messageId !== "string"
  ) {
    return false;
  }
  return true;
}

export function createAcpxRuntimeDeltaCoalescer(
  options: AcpxRuntimeDeltaCoalescerOptions,
): AcpxRuntimeDeltaCoalescer {
  const intervalMs =
    options.flushIntervalMs ?? ACPX_RUNTIME_DELTA_COALESCE_INTERVAL_MS;
  const maxChars =
    options.maxChars ?? ACPX_RUNTIME_DELTA_COALESCE_MAX_CHARS;
  const scheduleTimeout = options.setTimeout ?? setTimeout;
  const cancelTimeout = options.clearTimeout ?? clearTimeout;
  let pending: PendingDelta | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      cancelTimeout(timer);
      timer = null;
    }
  };

  const emitText = (
    payload: RuntimeDeltaPayload,
    text: string,
    turnId: string | null,
  ): void => {
    if (text.length <= maxChars) {
      options.emitFrame({ ...payload, text }, turnId);
      return;
    }
    for (let offset = 0; offset < text.length; offset += maxChars) {
      options.emitFrame(
        { ...payload, text: text.slice(offset, offset + maxChars) },
        turnId,
      );
    }
  };

  const flush = (): void => {
    clearTimer();
    const current = pending;
    pending = null;
    if (current === null) return;
    emitText(current.payload, current.text, current.turnId);
  };

  const schedule = () => {
    if (timer !== null) return;
    timer = scheduleTimeout(() => {
      timer = null;
      try {
        flush();
      } catch {
        // A failed timer flush is a writer failure already handled by stdout
        // error handlers; never let an async timer crash the sidecar.
        pending = null;
      }
    }, intervalMs);
    // The process stays alive through stdin; an idle timer must not delay the
    // natural exit path after shutdown has flushed explicitly.
    timer.unref?.();
  };

  const keyFor = (
    payload: RuntimeDeltaPayload,
    turnId: string | null,
  ): string =>
    [
      turnId ?? "",
      payload.type,
      typeof payload.stream === "string" ? payload.stream : "",
      typeof payload.messageId === "string" ? payload.messageId : "",
    ].join("\u0000");

  return {
    accept(payload, turnId) {
      if (!isCoalescibleRuntimeDelta(payload)) return false;
      const key = keyFor(payload, turnId);
      if (
        pending !== null &&
        (pending.key !== key || pending.turnId !== turnId)
      ) {
        flush();
      }
      const text = payload.text;
      if (pending !== null && pending.text.length + text.length > maxChars) {
        flush();
      }
      if (pending === null) {
        if (text.length >= maxChars) {
          emitText(payload, text, turnId);
          return true;
        }
        // Copy so later mutation by the caller cannot change buffered text.
        const base = { ...payload, text: "" };
        pending = { key, turnId, payload: base, text };
        schedule();
        return true;
      }
      pending.text += text;
      if (pending.text.length >= maxChars) {
        flush();
      }
      return true;
    },
    flush,
    dispose() {
      clearTimer();
      pending = null;
    },
    pendingChars() {
      return pending?.text.length ?? 0;
    },
  };
}
