/** Plain data shapes shared by adapters, agents, storage and the dashboard. */

export interface ProductSnapshot {
  externalId: string;
  title: string;
  url: string;
  /** Lowest variant price, in the store currency. */
  price: number | null;
  currency: string;
  /** "Was" price shown crossed out, only when higher than price. */
  compareAt?: number | null;
  available: boolean;
  image?: string | null;
  vendor?: string | null;
  productType?: string | null;
  tags?: string[];
  /** When the store says the product was published. */
  publishedAt?: string | null;
}

export type StoreKind = "competitor" | "own";

export interface Store {
  id: number;
  name: string;
  url: string;
  platform: string;
  kind: StoreKind;
  currency?: string;
  addedAt: string;
  lastChecked?: string | null;
  lastError?: string | null;
}

export interface Product extends ProductSnapshot {
  id: number;
  storeId: number;
  firstSeen: string;
  lastSeen: string;
  removed: boolean;
}

export interface PricePoint {
  ts: string;
  price: number | null;
  compareAt?: number | null;
  available: boolean;
}

export interface WatchItem {
  id: number;
  name: string;
  supplierUrl?: string | null;
  supplierCost: number;
  shippingCost: number;
  sellPrice: number;
  feePct: number;
  feeFixed: number;
  adCost: number;
  minMarginPct: number;
  currency: string;
  supplierAvailable: boolean;
  image?: string | null;
  addedAt: string;
  lastChecked?: string | null;
  lastError?: string | null;
}

export type Severity = "info" | "good" | "warn" | "bad";
export type EventStatus = "new" | "done" | "dismissed";

export const EVENT_TYPES = {
  new_product: "New product",
  price_drop: "Price drop",
  price_rise: "Price rise",
  out_of_stock: "Out of stock",
  back_in_stock: "Back in stock",
  removed: "Product removed",
  fake_discount: "Fake discount",
  cost_change: "Supplier cost change",
  margin_alert: "Margin alert",
  supplier_unavailable: "Supplier out of stock",
  opportunity: "Opportunity",
  brief: "Brief",
} as const;

export type EventType = keyof typeof EVENT_TYPES;

export interface HawkEvent {
  id: number;
  ts: string;
  type: EventType;
  severity: Severity;
  title: string;
  storeId?: number | null;
  productId?: number | null;
  watchId?: number | null;
  detail: Record<string, unknown>;
  status: EventStatus;
}

export interface Run {
  id: number;
  ts: string;
  agent: string;
  decision: string;
  summary: string;
  ok: boolean;
}
