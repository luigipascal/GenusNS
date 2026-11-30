import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function signingSecret(): string {
  return (
    process.env.NEWSLETTER_UNSUB_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    ""
  );
}

function legacySignatureHashes(): string[] {
  const raw = process.env.NEWSLETTER_UNSUB_LEGACY_HASHES?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[0-9a-f]{64}$/.test(h));
}

function hmacSignature(key: string, email: string): string {
  return createHmac("sha256", key)
    .update(email.trim().toLowerCase())
    .digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function unsubscribeSignature(email: string): string {
  const key = signingSecret();
  if (!key) return "";
  return hmacSignature(key, email);
}

export function unsubscribeUrl(origin: string, email: string): string {
  const e = encodeURIComponent(email.trim().toLowerCase());
  const sig = unsubscribeSignature(email);
  return `${origin.replace(/\/$/, "")}/api/newsletter/unsubscribe?email=${e}&sig=${sig}`;
}

export function verifyUnsubscribe(email: string, sig: string): boolean {
  const normEmail = email.trim().toLowerCase();
  const normSig = (sig || "").trim().toLowerCase();
  if (!normEmail || !normSig) return false;

  const expected = unsubscribeSignature(normEmail);
  if (expected && safeEqualHex(expected, normSig)) {
    return true;
  }

  const legacyHashes = legacySignatureHashes();
  if (legacyHashes.length > 0 && /^[0-9a-f]{64}$/.test(normSig)) {
    const candidateHash = createHash("sha256")
      .update(`${normEmail}:${normSig}`)
      .digest("hex");
    let matched = false;
    for (const expectedHash of legacyHashes) {
      if (safeEqualHex(expectedHash, candidateHash)) {
        matched = true;
      }
    }
    if (matched) return true;
  }

  return false;
}
