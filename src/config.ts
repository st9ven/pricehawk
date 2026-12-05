/** Where Pricehawk keeps data, and the seller's settings. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function hawkHome(): string {
  const dir = process.env.PRICEHAWK_HOME || join(homedir(), ".pricehawk");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export interface Settings {
  /** What the seller sells or wants to sell. The Scout uses it to judge fit. */
  niche: string;
  currency: string;
  /** Defaults applied to new watchlist items. */
  feePct: number;
  feeFixed: number;
  adCost: number;
  minMarginPct: number;
  /** Alert thresholds (percent). */
  priceChangeThresholdPct: number;
  costChangeThresholdPct: number;
  /** Scheduling, in minutes. */
  storeCheckEvery: number;
  watchCheckEvery: number;
  briefEvery: number;
  /** AI brain: auto | claude-code | api | off */
  brain: "auto" | "claude-code" | "api" | "off";
  model: string;
  /** Seconds between requests to the same site. */
  requestDelay: number;
  /** Language the agents write in (en, es, pt, ...). */
  language: string;
  port: number;
}

export const DEFAULT_SETTINGS: Settings = {
  niche: "",
  currency: "USD",
  feePct: 2.9,
  feeFixed: 0.3,
  adCost: 0,
  minMarginPct: 25,
  priceChangeThresholdPct: 3,
  costChangeThresholdPct: 5,
  storeCheckEvery: 360,
  watchCheckEvery: 180,
  briefEvery: 720,
  brain: "auto",
  model: "",
  requestDelay: 1.5,
  language: "en",
  port: 5555,
};

const file = () => join(hawkHome(), "config.json");

export function loadSettings(): Settings {
  if (!existsSync(file())) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(file(), "utf8")) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): string {
  writeFileSync(file(), JSON.stringify(s, null, 2));
  return file();
}
