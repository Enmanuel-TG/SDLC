/**
 * Cursor Agent CLI adapter (read-only, headless JSON).
 * Auth: `agent login` or CURSOR_API_KEY.
 */
import { spawn } from "node:child_process";
import type { EngineFactory } from "./types.ts";

const DEFAULT_MODEL_ALIASES = new Set(["", "default", "auto-default", "small", "mini", "nano"]);

type CursorResult = {
  is_error?: boolean;
  result?: string;
  session_id?: string;
  chatId?: string;
};

export function cursorEngine(options: {
  command?: string;
  args?: string[];
  timeoutMs?: number;
} = {}): EngineFactory {
  const command = options.command ?? process.env["CURSOR_AGENT_BIN"] ?? "agent";
  const extraArgs =
    options.args ?? (process.env["CURSOR_AGENT_ARGS"] ?? "").split(" ").filter(Boolean);
  const timeoutMs = options.timeoutMs ?? 600_000;

  return (agentOptions) => {
    let sessionId: string | undefined;
    const closeController = new AbortController();

    return {
      async ask(prompt, askOptions = {}) {
        const signal = askOptions.signal
          ? AbortSignal.any([askOptions.signal, closeController.signal])
          : closeController.signal;
        const model = agentOptions.model;
        const args = [
          "-p",
          "--output-format",
          "json",
          ...(model && !DEFAULT_MODEL_ALIASES.has(model) ? ["--model", model] : []),
          ...(sessionId ? ["--resume", sessionId] : []),
          ...extraArgs,
          prompt,
        ];
        const out = await runCli(command, args, { signal, timeoutMs });
        if (out.is_error) throw new Error(`Cursor agent error: ${out.result ?? "unknown"}`);
        sessionId = out.session_id ?? out.chatId ?? sessionId;
        return out.result ?? "";
      },
      async close() {
        closeController.abort(new DOMException("Agent closed", "AbortError"));
      },
    };
  };
}

function runCli(
  command: string,
  args: string[],
  opts: { signal: AbortSignal; timeoutMs: number },
): Promise<CursorResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      signal: opts.signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs);
    timer.unref();
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (c: string) => (stdout += c));
    child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c));
    child.once("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(
        err.code === "ENOENT"
          ? new Error(
              `Cursor CLI "${command}" not found. Install (curl https://cursor.com/install -fsS | bash) or set CURSOR_AGENT_BIN.`,
            )
          : err,
      );
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Cursor CLI exited with code ${code}`));
        return;
      }
      const line = stdout
        .trim()
        .split("\n")
        .reverse()
        .find((l) => l.trim().startsWith("{"));
      try {
        resolve(JSON.parse(line ?? stdout) as CursorResult);
      } catch {
        reject(new Error(`Cursor CLI returned non-JSON: ${stdout.slice(0, 300)}`));
      }
    });
  });
}
