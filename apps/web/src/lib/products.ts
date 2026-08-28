import { access, readFile } from "node:fs/promises";
import path from "node:path";
import {
  dataRoot,
  resolveTrackAudioPath,
  resolveTrackPackagePath,
} from "./orders";

export type ProductSku =
  | "master"
  | "genome"
  | "bundle_track"
  | "set_20"
  | "full_catalogue";

export const PRODUCT_SKUS: ProductSku[] = [
  "master",
  "genome",
  "bundle_track",
  "set_20",
  "full_catalogue",
];

export const SET_SKU: ProductSku = "set_20";
export const DEFAULT_SET_SIZE = 20;

type ProductFile = {
  schema?: string;
  currency?: string;
  prices_pence?: Partial<Record<ProductSku, number>>;
  set_size?: number;
  catalogue_anchor_gbp?: number;
};

const DEFAULT_PRICES: Record<ProductSku, number> = {
  master: 299,
  genome: 199,
  bundle_track: 399,
  set_20: 2499,
  full_catalogue: 2499,
};

let cached: ProductFile | null = null;

async function loadConfig(): Promise<ProductFile> {
  if (cached) return cached;
  try {
    const raw = await readFile(path.join(dataRoot(), "products.json"), "utf8");
    cached = JSON.parse(raw) as ProductFile;
  } catch {
    cached = {};
  }
  return cached;
}

export async function pricePence(sku: ProductSku): Promise<number> {
  const cfg = await loadConfig();
  return cfg.prices_pence?.[sku] ?? DEFAULT_PRICES[sku];
}

export async function catalogueAnchorGbp(): Promise<number> {
  const cfg = await loadConfig();
  return cfg.catalogue_anchor_gbp ?? 80;
}

export async function setSize(): Promise<number> {
  const cfg = await loadConfig();
  const n = cfg.set_size ?? DEFAULT_SET_SIZE;
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_SET_SIZE;
}

export function isSetSku(sku: string | undefined): boolean {
  return sku === "set_20" || sku === "full_catalogue";
}

export function parseTrackIds(raw: string | string[] | undefined): string[] {
  const parts = Array.isArray(raw) ? raw : (raw ?? "").split(/[,\s]+/);
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of parts) {
    const id = shortId(part);
    if (id.length !== 6 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function formatGbpFromPence(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

export function skuLabel(sku: ProductSku, id?: string): string {
  const short = (id ?? "").toUpperCase().slice(0, 6);
  if (isSetSku(sku)) return "GENUS//NS — a set of 20";
  if (sku === "master") return `GENUS//NS — ${short} master`;
  if (sku === "genome") return `GENUS//NS — ${short} builder pack`;
  return `GENUS//NS — ${short} master + builder pack`;
}

export function skuDescription(sku: ProductSku, opts?: { wav: boolean }): string {
  if (isSetSku(sku)) {
    return "Twenty species of your choosing — master + builder pack each. Instant download. Digital goods — no refunds once downloaded.";
  }
  if (sku === "master") {
    return opts?.wav
      ? "Release master: MP3 320 + WAV. Instant download. Digital goods — no refunds once downloaded."
      : "Release master: MP3 320. Instant download. Digital goods — no refunds once downloaded.";
  }
  if (sku === "genome") {
    return "Builder pack: law.json, compose prompt, MIDI sketch, grid/tuning/form artefacts, 3000² cover. Not the release master.";
  }
  return "Master (MP3/WAV) plus builder pack (law + artefacts). Instant download. Digital goods — no refunds once downloaded.";
}

export function shortId(raw: string): string {
  return raw.replace(/[^a-fA-F0-9]/gi, "").slice(0, 6).toUpperCase();
}

export async function hasGenomePack(id: string): Promise<boolean> {
  const short = shortId(id);
  if (await resolveTrackPackagePath(short)) return true;
  const candidates = [
    path.join(dataRoot(), "packages", short, "raw", "LAW.json"),
    path.join(dataRoot(), "packages", short, "PACKAGE.json"),
    path.join(dataRoot(), "READY_FOR_DITTO", short, "provenance", "LAW.json"),
  ];
  for (const file of candidates) {
    try {
      await access(file);
      return true;
    } catch {
      /* next */
    }
  }
  return false;
}

export async function hasMasterAudio(id: string): Promise<boolean> {
  return Boolean(await resolveTrackAudioPath(shortId(id)));
}

export async function speciesOffer(id: string): Promise<{
  id: string;
  buyable: boolean;
  hasMaster: boolean;
  hasGenome: boolean;
  products: ProductSku[];
}> {
  const short = shortId(id);
  const [master, genome] = await Promise.all([
    hasMasterAudio(short),
    hasGenomePack(short),
  ]);
  const products: ProductSku[] = [];
  if (master) products.push("master");
  if (genome) products.push("genome");
  if (master && genome) products.push("bundle_track");
  return {
    id: short,
    buyable: products.length > 0,
    hasMaster: master,
    hasGenome: genome,
    products,
  };
}

export function isProductSku(value: string | undefined): value is ProductSku {
  return Boolean(value && PRODUCT_SKUS.includes(value as ProductSku));
}

export function downloadContents(sku: ProductSku, id?: string): string[] {
  const short = (id ?? "").toUpperCase().slice(0, 6);
  if (isSetSku(sku)) {
    const extras = (id ?? "")
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.length === 6);
    if (extras.length) {
      return [`GENUS-set-20.zip — ${extras.join(", ")}`];
    }
    return ["GENUS-set-20.zip — 20 species, master + builder pack each"];
  }
  if (sku === "master") {
    return [`GENUS-${short}-master.mp3`, `GENUS-${short}-master.wav`];
  }
  if (sku === "genome") {
    return [`GENUS-${short}-genome.zip`];
  }
  return [`GENUS-${short}-pack.zip`];
}
