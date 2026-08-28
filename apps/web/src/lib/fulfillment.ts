import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { listLiveExperiments } from "./liveCatalog";
import {
  dataRoot,
  resolveTrackAudioPath,
  resolveTrackPackagePath,
} from "./orders";
import {
  hasGenomePack,
  hasMasterAudio,
  shortId,
  speciesOffer,
  type ProductSku,
} from "./products";
import { zipStore } from "./zipStore";

export interface FulfillmentFile {
  path: string;
  filename: string;
  mime: string;
}

function mimeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".zip") return "application/zip";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".wav") return "audio/wav";
  return "application/octet-stream";
}

async function readIfExists(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

async function ensureWav(mp3Path: string): Promise<string | null> {
  const wavPath = mp3Path.replace(/\.mp3$/i, ".wav");
  try {
    const s = await stat(wavPath);
    if (s.size > 1000) return wavPath;
  } catch {
    /* convert */
  }
  await mkdir(path.dirname(wavPath), { recursive: true });
  const ok = await new Promise<boolean>((resolve) => {
    const child = spawn("ffmpeg", ["-y", "-i", mp3Path, wavPath], {
      stdio: "ignore",
    });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
  return ok ? wavPath : null;
}

async function masterEntries(id: string): Promise<{ name: string; data: Buffer }[]> {
  const audio = await resolveTrackAudioPath(id);
  if (!audio) return [];
  const entries: { name: string; data: Buffer }[] = [];
  const mp3 =
    audio.toLowerCase().endsWith(".mp3")
      ? audio
      : audio.replace(/\.[^.]+$/, ".mp3");
  const mp3Buf = (await readIfExists(mp3)) ?? (await readIfExists(audio));
  if (mp3Buf) entries.push({ name: `GENUS-${id}-master.mp3`, data: mp3Buf });
  const wavSrc =
    audio.toLowerCase().endsWith(".wav")
      ? audio
      : await ensureWav(audio.toLowerCase().endsWith(".mp3") ? audio : mp3);
  if (wavSrc) {
    const wavBuf = await readIfExists(wavSrc);
    if (wavBuf) entries.push({ name: `GENUS-${id}-master.wav`, data: wavBuf });
  }
  return entries;
}

const GENOME_FILES: Array<{ dest: string; rel: string[] }> = [
  { dest: "cover.png", rel: ["cover.png"] },
  { dest: "law.json", rel: ["raw/LAW.json", "LAW.json"] },
  { dest: "compose_instruction.json", rel: ["raw/COMPOSE_INSTRUCTION.json"] },
  { dest: "foundry_brief.json", rel: ["raw/foundry_brief.json"] },
  { dest: "prompts.json", rel: ["raw/prompts.json"] },
  { dest: "loop_approx.mid", rel: ["raw/loop_approx.mid"] },
  { dest: "grid.json", rel: ["raw/grid.json"] },
  { dest: "tuning.json", rel: ["raw/tuning.json"] },
  { dest: "form_path.json", rel: ["raw/form_path.json"] },
  { dest: "events.json", rel: ["raw/events.json"] },
  { dest: "manifest.json", rel: ["raw/MANIFEST.json", "PACKAGE.json"] },
];

async function genomeEntries(id: string): Promise<{ name: string; data: Buffer }[]> {
  const existing = await resolveTrackPackagePath(id);
  if (existing) {
    const buf = await readIfExists(existing);
    if (buf) return [{ name: path.basename(existing), data: buf }];
  }
  const roots = [
    path.join(dataRoot(), "packages", id),
    path.join(dataRoot(), "READY_FOR_DITTO", id),
  ];
  const cover = path.join(dataRoot(), "covers", `${id.toLowerCase()}.png`);
  const entries: { name: string; data: Buffer }[] = [];
  const coverBuf = await readIfExists(cover);
  if (coverBuf) entries.push({ name: `${id}/cover.png`, data: coverBuf });
  for (const root of roots) {
    for (const spec of GENOME_FILES) {
      if (entries.some((e) => e.name.endsWith(`/${spec.dest}`) || e.name === spec.dest)) {
        continue;
      }
      for (const rel of spec.rel) {
        const buf = await readIfExists(path.join(root, rel));
        if (buf) {
          entries.push({ name: `${id}/${spec.dest}`, data: buf });
          break;
        }
      }
    }
  }
  return entries;
}

async function cachePath(name: string): Promise<string> {
  const dir = path.join(dataRoot(), "fulfillment");
  await mkdir(dir, { recursive: true });
  return path.join(dir, name);
}

export async function assembleDownload(
  sku: ProductSku,
  trackId?: string,
  trackIdsRaw?: string,
): Promise<FulfillmentFile | null> {
  if (sku === "full_catalogue" || sku === "set_20") {
    const dest = await cachePath(
      `GENUS-set-20-${(trackIdsRaw ?? "open").slice(0, 40).replace(/[^A-Za-z0-9,]/g, "")}.zip`,
    );
    let ids = (trackIdsRaw ?? "")
      .split(",")
      .map((s) => shortId(s))
      .filter((s) => s.length === 6);
    if (!ids.length) {
      const experiments = await listLiveExperiments();
      for (const e of experiments) {
        const id = shortId(e.digest);
        const offer = await speciesOffer(id);
        if (offer.buyable) ids.push(id);
        if (ids.length >= 20) break;
      }
    }
    const parts: { name: string; data: Buffer }[] = [];
    for (const id of ids) {
      const master = await masterEntries(id);
      const genome = await genomeEntries(id);
      for (const e of master) parts.push({ name: `${id}/${e.name}`, data: e.data });
      for (const e of genome) {
        const name = e.name.includes("/") ? e.name : `${id}/${e.name}`;
        parts.push({ name, data: e.data });
      }
    }
    if (!parts.length) return null;
    await writeFile(dest, zipStore(parts));
    return { path: dest, filename: "GENUS-set-20.zip", mime: "application/zip" };
  }

  const id = shortId(trackId ?? "");
  if (!id) return null;

  if (sku === "genome") {
    const existing = await resolveTrackPackagePath(id);
    if (existing) {
      return { path: existing, filename: `GENUS-${id}-genome.zip`, mime: "application/zip" };
    }
    const entries = await genomeEntries(id);
    if (!entries.length) return null;
    const dest = await cachePath(`GENUS-${id}-genome.zip`);
    await writeFile(dest, zipStore(entries));
    return { path: dest, filename: `GENUS-${id}-genome.zip`, mime: "application/zip" };
  }

  if (sku === "master") {
    const entries = await masterEntries(id);
    if (!entries.length) return null;
    if (entries.length === 1 && entries[0]!.name.endsWith(".mp3")) {
      const audio = await resolveTrackAudioPath(id);
      if (audio) {
        return { path: audio, filename: entries[0]!.name, mime: mimeFor(audio) };
      }
    }
    const dest = await cachePath(`GENUS-${id}-master.zip`);
    await writeFile(dest, zipStore(entries));
    return { path: dest, filename: `GENUS-${id}-master.zip`, mime: "application/zip" };
  }

  const entries = [
    ...(await masterEntries(id)),
    ...(await genomeEntries(id)),
  ];
  if (!entries.length) return null;
  const dest = await cachePath(`GENUS-${id}-pack.zip`);
  await writeFile(dest, zipStore(entries));
  return { path: dest, filename: `GENUS-${id}-pack.zip`, mime: "application/zip" };
}

export async function offerWarnings(): Promise<string[]> {
  const warnings: string[] = [];
  const experiments = await listLiveExperiments();
  for (const e of experiments) {
    const id = shortId(e.digest);
    const genome = await hasGenomePack(id);
    const master = await hasMasterAudio(id);
    if (genome && !master) {
      warnings.push(`${id}: genome pack present, master audio missing — hide master SKU`);
    }
  }
  return warnings;
}

export async function buyableCount(): Promise<number> {
  const experiments = await listLiveExperiments();
  let n = 0;
  for (const e of experiments) {
    if ((await speciesOffer(shortId(e.digest))).buyable) n += 1;
  }
  return n;
}

/** @internal used by catalog to avoid unused import lint if tree-shaken */
export async function listPackageFiles(id: string): Promise<string[]> {
  try {
    return await readdir(path.join(dataRoot(), "packages", shortId(id)));
  } catch {
    return [];
  }
}
