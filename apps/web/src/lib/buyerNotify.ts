import type { CommerceOrder } from "./orders";
import { saveOrder } from "./orders";
import { downloadContents, isProductSku } from "./products";
import { unsubscribeUrl } from "./newsletterUnsub";

const FROM_EMAIL =
  process.env.BREVO_FROM_EMAIL?.trim() || "genusns@genusns.com";
const FROM_NAME = process.env.BREVO_FROM_NAME?.trim() || "GENUS//NS";

function parseListId(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function brevoHeaders(apiKey: string): Record<string, string> {
  return {
    "api-key": apiKey,
    "content-type": "application/json",
    accept: "application/json",
  };
}

async function addToList(apiKey: string, email: string): Promise<void> {
  const listId = parseListId(process.env.BREVO_NEWSLETTER_LIST_ID);
  if (!listId) return;
  const res = await fetch("https://api.brevo.com/v3/contacts", {
    method: "POST",
    headers: brevoHeaders(apiKey),
    body: JSON.stringify({
      email,
      listIds: [listId],
      updateEnabled: true,
    }),
  });
  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const err = await res.text().catch(() => "");
    console.error("[buyerNotify] list add failed", res.status, err.slice(0, 300));
  }
}

async function sendDownloadLetter(opts: {
  apiKey: string;
  email: string;
  origin: string;
  downloadUrl: string;
  files: string[];
  sku: string;
}): Promise<void> {
  const unsub = unsubscribeUrl(opts.origin, opts.email);
  const fileLines = opts.files.map((f) => `· ${f}`).join("\n");
  const htmlFiles = opts.files.map((f) => `<li>${f}</li>`).join("");
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: brevoHeaders(opts.apiKey),
    body: JSON.stringify({
      sender: { name: FROM_NAME, email: FROM_EMAIL },
      to: [{ email: opts.email }],
      subject: "GENUS//NS — your download is ready",
      textContent: [
        "Your download is ready.",
        "",
        fileLines,
        "",
        `We've emailed a permanent link: ${opts.downloadUrl}`,
        "",
        "Digital download — no refunds once downloaded.",
        `Receipts: Rondanini Publishing Ltd t/a 0dB_Labs.`,
        "",
        `Unsubscribe from species letters: ${unsub}`,
      ].join("\n"),
      htmlContent: `<p>Your download is ready.</p><ul>${htmlFiles}</ul><p><a href="${opts.downloadUrl}">We've emailed a permanent link.</a></p><p>Digital download — no refunds once downloaded. Receipts: Rondanini Publishing Ltd t/a 0dB_Labs.</p><p><a href="${unsub}">Unsubscribe</a></p>`,
      tags: ["genusns-download", opts.sku],
    }),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`download mail ${res.status}: ${err.slice(0, 400)}`);
  }
}

/** Add buyer to the species list and email the re-download link. Idempotent per order. */
export async function notifyPaidOrder(
  order: CommerceOrder,
  origin: string,
): Promise<void> {
  const email = order.customerEmail?.trim().toLowerCase();
  if (!email || !order.downloadToken) return;
  if (order.notes?.includes("buyer notified")) return;

  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return;

  const skuRaw = order.sku ?? order.metadata?.sku ?? "bundle_track";
  const sku = isProductSku(skuRaw) ? skuRaw : "bundle_track";
  const files = downloadContents(sku, order.trackId);
  const downloadUrl = `${origin.replace(/\/$/, "")}/api/download/${order.downloadToken}`;

  await addToList(apiKey, email);
  await sendDownloadLetter({
    apiKey,
    email,
    origin,
    downloadUrl,
    files,
    sku,
  });

  order.notes = [order.notes, "buyer notified"].filter(Boolean).join(" · ");
  await saveOrder(order);
}
