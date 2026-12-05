import type { Brain } from "../brain.js";
import type { Settings } from "../config.js";
import type { Db } from "../db.js";
import type { Fetcher } from "../http.js";

export interface AgentContext {
  db: Db;
  settings: Settings;
  fetcher: Fetcher;
  brain: Brain;
  log: (line: string) => void;
}

export interface AgentResult {
  summary: string;
  events: number;
}

export const money = (n: number | null | undefined, currency = "USD") =>
  n == null ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  pt: "Portuguese",
  fr: "French",
  de: "German",
  it: "Italian",
};
