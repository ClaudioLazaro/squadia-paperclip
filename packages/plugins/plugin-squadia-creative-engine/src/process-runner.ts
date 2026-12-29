import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import path from "node:path";
import { CreativeError } from "./errors.js";

export interface ProcessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
}

export interface ProcessOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  signal?: AbortSignal;
  maxOutputBytes?: number;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  /** Optional bytes written to stdin before closing it. */
  input?: string | Buffer;
}

export interface ProcessHandle {
  child: ChildProcessByStdio<Writable, Readable, Readable>;
  stdin: Writable;
  result: Promise<ProcessResult>;
  kill: () => void;
}

function safeEnv(cwd: string | undefined, extra?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "",
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    NODE_ENV: "production",
  };
  if (process.platform === "win32") {
    env.SYSTEMROOT = process.env.SYSTEMROOT ?? process.env.WINDIR ?? "";
    env.WINDIR = process.env.WINDIR ?? process.env.SYSTEMROOT ?? "";
    env.USERPROFILE = process.env.USERPROFILE ?? "";
    env.APPDATA = process.env.APPDATA ?? "";
    env.LOCALAPPDATA = process.env.LOCALAPPDATA ?? "";
  }
  if (cwd) {
    env.HOME = cwd;
    env.TMPDIR = path.join(cwd, ".tmp");
    env.TEMP = path.join(cwd, ".tmp");
    env.TMP = path.join(cwd, ".tmp");
    env.XDG_CACHE_HOME = path.join(cwd, ".cache");
    env.XDG_CONFIG_HOME = path.join(cwd, ".config");
  }
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

/**
 * Spawn an allowlisted binary with an argument array (never a shell).
 * Enforces timeout/abort by killing the child process and capturing bounded
 * stdout/stderr for diagnostics.
 */
export function spawnProcess(binary: string, args: string[], options: ProcessOptions = {}): ProcessHandle {
  const maxBytes = options.maxOutputBytes ?? 512 * 1024;
  const startedAt = Date.now();
  const child = spawn(binary, args, {
    cwd: options.cwd,
    env: safeEnv(options.cwd, options.env),
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  }) as ChildProcessByStdio<Writable, Readable, Readable>;

  let stdout = "";
  let stderr = "";
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let timedOut = false;
  let aborted = false;
  let settled = false;
  let killTimer: NodeJS.Timeout | null = null;

  const append = (current: string, chunk: Buffer, kind: "stdout" | "stderr"): { text: string; size: number } => {
    const remaining = maxBytes - (kind === "stdout" ? stdoutBytes : stderrBytes);
    if (remaining <= 0) return { text: current, size: 0 };
    const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
    if (kind === "stdout") stdoutBytes += slice.length;
    else stderrBytes += slice.length;
    return { text: current + slice.toString("utf8"), size: slice.length };
  };

  child.stdout.on("data", (chunk: Buffer) => {
    const next = append(stdout, chunk, "stdout");
    stdout = next.text;
    if (next.size > 0) options.onStdout?.(chunk.subarray(0, next.size).toString("utf8"));
  });
  child.stderr.on("data", (chunk: Buffer) => {
    const next = append(stderr, chunk, "stderr");
    stderr = next.text;
    if (next.size > 0) options.onStderr?.(chunk.subarray(0, next.size).toString("utf8"));
  });
  // Ignore EPIPE when a consumer closes stdin early (e.g. ffmpeg fails fast).
  child.stdin.on("error", () => undefined);
  if (options.input !== undefined) {
    child.stdin.end(options.input);
  }

  const kill = () => {
    if (settled) return;
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
    if (!killTimer) {
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
      }, 1500);
      killTimer.unref?.();
    }
  };

  const timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : undefined;
  const timer = timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        kill();
      }, timeoutMs)
    : null;
  timer?.unref?.();

  const onAbort = () => {
    aborted = true;
    kill();
  };
  if (options.signal) {
    if (options.signal.aborted) onAbort();
    else options.signal.addEventListener("abort", onAbort, { once: true });
  }

  const result = new Promise<ProcessResult>((resolve, reject) => {
    child.once("error", (err) => {
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", onAbort);
      reject(
        new CreativeError(
          "process_spawn_failed",
          `Falha ao executar ${path.basename(binary)}: ${err.message}`,
          { binary: path.basename(binary) },
        ),
      );
    });
    child.once("close", (exitCode, signal) => {
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({
        exitCode,
        signal,
        stdout,
        stderr,
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt,
      });
    });
  });

  return { child, stdin: child.stdin, result, kill };
}

export async function runProcess(binary: string, args: string[], options: ProcessOptions = {}): Promise<ProcessResult> {
  return spawnProcess(binary, args, options).result;
}

export async function runProcessBuffer(
  binary: string,
  args: string[],
  options: ProcessOptions = {},
): Promise<{ stdout: Buffer; stderr: string; exitCode: number }> {
  const startedAt = Date.now();
  const child = spawn(binary, args, {
    cwd: options.cwd,
    env: safeEnv(options.cwd, options.env),
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  }) as ChildProcessByStdio<Writable, Readable, Readable>;
  child.stdin.on("error", () => undefined);
  child.stdin.end();
  const chunks: Buffer[] = [];
  let stderr = "";
  let timedOut = false;
  let aborted = false;
  const timer = options.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, options.timeoutMs)
    : null;
  const onAbort = () => {
    aborted = true;
    child.kill("SIGKILL");
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) onAbort();
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < 128 * 1024) stderr += chunk.toString("utf8");
  });
  try {
    const exitCode = await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code) => resolve(code ?? -1));
    });
    if (timedOut) throw new CreativeError("process_timeout", `${path.basename(binary)} timed out`, { durationMs: Date.now() - startedAt });
    if (aborted) throw new CreativeError("job_canceled", `${path.basename(binary)} was cancelled`);
    return { stdout: Buffer.concat(chunks), stderr, exitCode };
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
