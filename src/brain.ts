/**
 * The brain: how agents ask Claude to think.
 *
 * - "claude-code": runs the Claude Code CLI headless (`claude -p`). It uses the
 *   Claude plan you are already logged into, so there is no extra bill.
 * - "api": calls the Anthropic API with ANTHROPIC_API_KEY (pay per use).
 * - "off": agents fall back to rule-based heuristics. Everything still works.
 *
 * Each user runs Pricehawk on their own machine with their own plan.
 */
import { spawn, spawnSync } from "node:child_process";
import type { Settings } from "./config.js";

export type BrainMode = "claude-code" | "api" | "off";

const DEFAULT_API_MODEL = "claude-sonnet-5-5";
const TIMEOUT_MS = 180_000;

export function hasClaudeCli(): boolean {
  try {
    const r = spawnSync("claude", ["--version"], { encoding: "utf8", timeout: 15_000, shell: process.platform === "win32" });
    return r.status === 0;
  } catch {
    return false;
  }
}

export function resolveMode(settings: Pick<Settings, "brain">): BrainMode {
  if (settings.brain === "claude-code" || settings.brain === "api" || settings.brain === "off") return settings.brain;
  if (process.env.PRICEHAWK_BRAIN === "off") return "off";
  if (hasClaudeCli()) return "claude-code";
  if (process.env.ANTHROPIC_API_KEY) return "api";
  return "off";
}

export class Brain {
  readonly mode: BrainMode;

  constructor(private settings: Settings, mode?: BrainMode) {
    this.mode = mode ?? resolveMode(settings);
  }

  get enabled(): boolean {
    return this.mode !== "off";
  }

  describe(): string {
    if (this.mode === "claude-code") return "Claude Code (your Claude plan)";
    if (this.mode === "api") return `Anthropic API (${this.settings.model || DEFAULT_API_MODEL})`;
    return "off (rule-based only)";
  }

  async ask(prompt: string): Promise<string> {
    if (this.mode === "claude-code") return this.viaClaudeCode(prompt);
    if (this.mode === "api") return this.viaApi(prompt);
    throw new Error("Brain is off");
  }

  /** Ask for JSON and parse it, tolerating prose or code fences around it. */
  async askJson<T = unknown>(prompt: string): Promise<T> {
    const text = await this.ask(`${prompt}\n\nReply with JSON only. No prose, no code fences.`);
    return extractJson<T>(text);
  }

  private viaClaudeCode(prompt: string): Promise<string> {
    const args = ["-p", "--output-format", "json", "--no-session-persistence", "--disallowedTools", "Bash,Edit,Write,WebFetch,WebSearch"];
    if (this.settings.model) args.push("--model", this.settings.model);
    return new Promise((resolve, reject) => {
      const child = spawn("claude", args, { stdio: ["pipe", "pipe", "pipe"], shell: process.platform === "win32" });
      let out = "";
      let err = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error("Claude Code timed out"));
      }, TIMEOUT_MS);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) return reject(new Error(`Claude Code exited with ${code}: ${err.slice(0, 400)}`));
        try {
          const parsed = JSON.parse(out);
          if (parsed.is_error) return reject(new Error(String(parsed.result ?? "Claude Code error")));
          resolve(String(parsed.result ?? ""));
        } catch {
          resolve(out);
        }
      });
      child.stdin.end(prompt);
    });
  }

  private async viaApi(prompt: string): Promise<string> {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: this.settings.model || DEFAULT_API_MODEL,
        max_tokens: 4000,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const data: any = await res.json();
    if (!res.ok) throw new Error(data?.error?.message ?? `Anthropic API error ${res.status}`);
    return (data.content ?? []).map((c: any) => c.text ?? "").join("");
  }
}

export function extractJson<T = unknown>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/g, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T;
    throw new Error("Claude did not return JSON");
  }
}
