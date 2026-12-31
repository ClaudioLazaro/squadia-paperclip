// Synthetic provider boundary for the real sidecar's delta-burst regression.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const BURST_CHUNK_COUNT = 13_558;
export const BURST_TOTAL_CHARS = 49_251;

export function burstChunks() {
  const chunks = [];
  let remaining = BURST_TOTAL_CHARS;
  for (let index = 0; index < BURST_CHUNK_COUNT; index += 1) {
    const length =
      index === BURST_CHUNK_COUNT - 1
        ? remaining
        : Math.max(1, Math.floor(BURST_TOTAL_CHARS / BURST_CHUNK_COUNT));
    chunks.push(String.fromCharCode(97 + (index % 26)).repeat(length));
    remaining -= length;
  }
  return chunks;
}

export class AcpxRuntimeHost {
  static async open(options) {
    const host = new AcpxRuntimeHost(options);
    await once(host.provider, "message");
    writeFileSync(
      join(process.env.PAPERCLIP_TEST_OUTPUT_ROOT, "provider-pid"),
      String(host.provider.pid),
    );
    return host;
  }

  constructor(options) {
    this.options = options;
    this.closed = false;
    this.closeCount = 0;
    this.result = new Promise((resolve) => {
      this.settle = resolve;
    });
    this.provider = spawn(
      process.execPath,
      [
        "-e",
        `
      process.on("SIGTERM", () => process.exit(0));
      process.on("disconnect", () => process.exit(0));
      process.send("ready");
      setInterval(() => {}, 1000);
    `,
      ],
      {
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        env: { PATH: process.env.PATH },
      },
    );
  }

  binding() {
    return {
      normalizedSessionId: this.options.normalizedSessionId,
      commandDigest: `sha256:${"a".repeat(64)}`,
      profileDigest: `sha256:${"b".repeat(64)}`,
      workspaceDigest: `sha256:${"c".repeat(64)}`,
      requestedModel: this.options.model,
      effectiveModel: this.options.model,
      permissionMode: this.options.permissionMode,
    };
  }

  identity() {
    const { commandDigest: _command, ...binding } = this.binding();
    return {
      schema: "paperclip.runner.acpx-identity.v2",
      ...binding,
      acpxRecordId: "delta-burst-record",
      backendSessionId: "delta-burst-backend",
      agentSessionId: "delta-burst-agent",
      providerLifetimeFenceCandidates: [49252, 49253, 49254],
    };
  }

  async status() {
    return {};
  }

  goalCapability() {
    return null;
  }

  steeringCapability() {
    return null;
  }

  startTurn({ requestId }) {
    const host = this;
    return {
      requestId,
      promptStarted: Promise.resolve(),
      result: this.result,
      events: (async function* () {
        try {
          for (let index = 0; index < BURST_CHUNK_COUNT && !host.closed; index += 1) {
            const length =
              index === BURST_CHUNK_COUNT - 1
                ? BURST_TOTAL_CHARS -
                  (BURST_CHUNK_COUNT - 1) * Math.floor(BURST_TOTAL_CHARS / BURST_CHUNK_COUNT)
                : Math.floor(BURST_TOTAL_CHARS / BURST_CHUNK_COUNT);
            yield {
              type: "text_delta",
              stream: "thought",
              text: String.fromCharCode(97 + (index % 26)).repeat(Math.max(1, length)),
              messageId: "burst-message",
            };
          }
        } finally {
          if (!host.closed) {
            host.closed = true;
            host.settle({ status: "completed", stopReason: "end_turn" });
          }
        }
      })(),
    };
  }

  async close({ reason }) {
    this.closeCount += 1;
    this.closed = true;
    const exited = once(this.provider, "exit");
    this.provider.kill("SIGTERM");
    const [code, signal] = await exited;
    writeFileSync(
      join(process.env.PAPERCLIP_TEST_OUTPUT_ROOT, "provider-cleanup.json"),
      JSON.stringify({
        reason,
        closeCount: this.closeCount,
        pid: this.provider.pid,
        code,
        signal,
      }),
    );
  }
}
