import { describe, expect, it, vi } from "vitest";
import {
  ACPX_RUNTIME_DELTA_COALESCE_MAX_CHARS,
  createAcpxRuntimeDeltaCoalescer,
  isCoalescibleRuntimeDelta,
} from "./acpx-runtime-delta-coalescer.js";

describe("ACPX runtime delta coalescer", () => {
  it("merges adjacent reasoning deltas without losing text or bytes", () => {
    const frames: Array<Record<string, unknown>> = [];
    const coalescer = createAcpxRuntimeDeltaCoalescer({
      emitFrame: (payload) => { frames.push(payload); return true; },
    });
    const chunks = ["Let", " me", " start", " by", " understanding", " the", " environment."];
    for (const text of chunks) {
      expect(coalescer.accept({
        type: "thinking",
        stream: "thought",
        text,
        tag: null,
        messageId: "msg-1",
      }, "turn-1")).toBe(true);
    }
    expect(frames).toEqual([]);
    expect(coalescer.pendingChars()).toBe(chunks.join("").length);
    coalescer.flush();
    expect(frames).toEqual([{
      type: "thinking",
      stream: "thought",
      text: chunks.join(""),
      tag: null,
      messageId: "msg-1",
    }]);
  });

  it("flushes on a different stream/message and preserves non-coalescible events", () => {
    const emitted: Array<[string | null, Record<string, unknown>]> = [];
    const coalescer = createAcpxRuntimeDeltaCoalescer({
      emitFrame: (payload, turnId) => { emitted.push([turnId, payload]); return true; },
    });
    expect(coalescer.accept({ type: "text_delta", text: "A", stream: "assistant", messageId: "m1" }, "t1")).toBe(true);
    expect(coalescer.accept({ type: "thinking", text: "B", stream: "thought", messageId: "m1" }, "t1")).toBe(true);
    expect(emitted.map(([, p]) => p)).toEqual([
      { type: "text_delta", text: "A", stream: "assistant", messageId: "m1" },
    ]);
    expect(coalescer.accept({ type: "thinking", text: "C", stream: "thought", messageId: "m1" }, "t1")).toBe(true);
    // A tool call / message boundary must not be swallowed or reordered.
    expect(coalescer.accept({ type: "tool_call", toolCallId: "tool-1" }, "t1")).toBe(false);
    expect(coalescer.accept({ type: "thinking", text: "D", stream: "thought", messageId: "m1", assistantMessageBoundary: { phase: "start" } }, "t1")).toBe(false);
    coalescer.flush();
    expect(emitted.map(([, p]) => p)).toEqual([
      { type: "text_delta", text: "A", stream: "assistant", messageId: "m1" },
      { type: "thinking", text: "BC", stream: "thought", messageId: "m1" },
    ]);
  });

  it("bounds each coalesced frame by maxChars", () => {
    const frames: Array<Record<string, unknown>> = [];
    const coalescer = createAcpxRuntimeDeltaCoalescer({
      emitFrame: payload => { frames.push(payload); return true; },
      maxChars: 8,
    });
    for (const text of ["1234", "5678", "90", "abc", "defgh"]) {
      coalescer.accept({ type: "text_delta", text, stream: "assistant", messageId: "m" }, "t");
    }
    coalescer.flush();
    expect(frames.map(frame => frame.text)).toEqual(["12345678", "90abc", "defgh"]);
    expect(frames.every(frame => String(frame.text).length <= 8)).toBe(true);
  });

  it("flushes on the configured timer and cancels a pending timer on dispose", () => {
    vi.useFakeTimers();
    try {
      const frames: Array<Record<string, unknown>> = [];
      const coalescer = createAcpxRuntimeDeltaCoalescer({
        emitFrame: payload => { frames.push(payload); return true; },
      });
      coalescer.accept({ type: "thinking", text: "tick", stream: "thought" }, "t");
      expect(frames).toEqual([]);
      vi.advanceTimersByTime(149);
      expect(frames).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(frames.map(frame => frame.text)).toEqual(["tick"]);

      coalescer.accept({ type: "thinking", text: "drop", stream: "thought" }, "t");
      coalescer.dispose();
      vi.advanceTimersByTime(1_000);
      expect(frames.map(frame => frame.text)).toEqual(["tick"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("collapses a 13,558-token reasoning burst into a handful of frames with exact text", () => {
    const realChunks: string[] = [];
    const totalChars = 49_251;
    const chunkCount = 13_558;
    let remaining = totalChars;
    for (let index = 0; index < chunkCount; index += 1) {
      const length = index === chunkCount - 1 ? remaining : Math.max(1, Math.floor(totalChars / chunkCount));
      const text = "x".repeat(length);
      realChunks.push(text);
      remaining -= length;
    }
    expect(realChunks.join("")).toHaveLength(totalChars);
    const frames: Array<Record<string, unknown>> = [];
    const coalescer = createAcpxRuntimeDeltaCoalescer({
      emitFrame: payload => { frames.push(payload); return true; },
    });
    for (const text of realChunks) {
      expect(coalescer.accept({ type: "thinking", stream: "thought", text, messageId: "msg" }, "turn")).toBe(true);
    }
    coalescer.flush();
    expect(frames.length).toBeLessThan(10);
    expect(frames.map(frame => frame.text).join("")).toBe(realChunks.join(""));
    expect(frames.every(frame => String(frame.text).length <= ACPX_RUNTIME_DELTA_COALESCE_MAX_CHARS)).toBe(true);
  });

  it("leaves empty/non-delta frames and history markers to the normal emitter", () => {
    expect(isCoalescibleRuntimeDelta({ type: "thinking", text: "" })).toBe(true);
    expect(isCoalescibleRuntimeDelta({ type: "thinking", text: "x", assistantMessageHistory: true })).toBe(false);
    expect(isCoalescibleRuntimeDelta({ type: "text_delta", text: "x", tag: "tool" })).toBe(false);
    expect(isCoalescibleRuntimeDelta({ type: "status", text: "x" })).toBe(false);
    expect(isCoalescibleRuntimeDelta(null)).toBe(false);
    expect(ACPX_RUNTIME_DELTA_COALESCE_MAX_CHARS).toBeGreaterThan(0);
  });
});
