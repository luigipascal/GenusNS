import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import {
  unsubscribeSignature,
  unsubscribeUrl,
  verifyUnsubscribe,
} from "./newsletterUnsub.ts";

const ENV_KEYS = [
  "NEWSLETTER_UNSUB_SECRET",
  "CRON_SECRET",
  "BREVO_API_KEY",
  "NEWSLETTER_UNSUB_LEGACY_HASHES",
] as const;

const ORIGINAL_ENV: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (ORIGINAL_ENV[k] === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = ORIGINAL_ENV[k];
    }
  }
});

describe("newsletterUnsub", () => {
  it("signs and verifies with dedicated NEWSLETTER_UNSUB_SECRET (case/whitespace insensitive email)", () => {
    process.env.NEWSLETTER_UNSUB_SECRET = "dedicated-unsub-secret-0123456789abcdef";
    delete process.env.CRON_SECRET;
    delete process.env.BREVO_API_KEY;
    delete process.env.NEWSLETTER_UNSUB_LEGACY_HASHES;

    const sig = unsubscribeSignature("Listener@Example.ORG");
    assert.match(sig, /^[0-9a-f]{64}$/);
    assert.equal(verifyUnsubscribe("  listener@example.org ", sig), true);
    assert.equal(verifyUnsubscribe("listener@example.org", sig.toUpperCase()), true);
    assert.equal(verifyUnsubscribe("other@example.org", sig), false);

    const url = new URL(unsubscribeUrl("https://genusns.com/", "Listener@Example.ORG"));
    assert.equal(url.origin, "https://genusns.com");
    assert.equal(url.pathname, "/api/newsletter/unsubscribe");
    assert.equal(url.searchParams.get("email"), "listener@example.org");
    assert.equal(verifyUnsubscribe("listener@example.org", url.searchParams.get("sig") ?? ""), true);
  });

  it("falls back to CRON_SECRET only when NEWSLETTER_UNSUB_SECRET is absent, never BREVO_API_KEY", () => {
    delete process.env.NEWSLETTER_UNSUB_SECRET;
    delete process.env.CRON_SECRET;
    process.env.BREVO_API_KEY = "xkeysib-never-use-as-hmac-secret";

    assert.equal(unsubscribeSignature("reader@genusns.com"), "");
    const brevoForged = createHmac("sha256", process.env.BREVO_API_KEY)
      .update("reader@genusns.com")
      .digest("hex");
    assert.equal(verifyUnsubscribe("reader@genusns.com", brevoForged), false);

    process.env.CRON_SECRET = "cron-fallback-secret";
    const cronSig = unsubscribeSignature("reader@genusns.com");
    assert.match(cronSig, /^[0-9a-f]{64}$/);
    assert.equal(verifyUnsubscribe("reader@genusns.com", cronSig), true);
    assert.equal(verifyUnsubscribe("reader@genusns.com", brevoForged), false);
  });

  it("rejects BREVO_API_KEY-signed tokens when NEWSLETTER_UNSUB_SECRET is active", () => {
    process.env.NEWSLETTER_UNSUB_SECRET = "dedicated-unsub-secret-0123456789abcdef";
    process.env.BREVO_API_KEY = "xkeysib-retired-or-active-api-key";

    const brevoSig = createHmac("sha256", process.env.BREVO_API_KEY)
      .update("subscriber@genusns.com")
      .digest("hex");
    assert.equal(verifyUnsubscribe("subscriber@genusns.com", brevoSig), false);
  });

  it("verifies allowlisted legacy SHA-256 email:sig digests without storing legacy secret, and rejects forged or cross-email tokens", () => {
    process.env.NEWSLETTER_UNSUB_SECRET = "new-dedicated-secret";
    const legacySecret = "retired-legacy-secret-never-stored";
    const aliceSig = createHmac("sha256", legacySecret)
      .update("alice@genusns.com")
      .digest("hex");
    const aliceLegacyHash = createHash("sha256")
      .update(`alice@genusns.com:${aliceSig}`)
      .digest("hex");

    process.env.NEWSLETTER_UNSUB_LEGACY_HASHES = `not-a-hash, ${aliceLegacyHash.toUpperCase()} `;

    assert.equal(verifyUnsubscribe("ALICE@GENUSNS.COM", aliceSig), true);
    // Same legacy signature cannot unsubscribe a different email address
    assert.equal(verifyUnsubscribe("bob@genusns.com", aliceSig), false);
    // Forged legacy-looking signature for an unlisted email signed with the old secret is rejected
    const bobLegacySig = createHmac("sha256", legacySecret)
      .update("bob@genusns.com")
      .digest("hex");
    assert.equal(verifyUnsubscribe("bob@genusns.com", bobLegacySig), false);
    // Malformed / tampered signatures are rejected
    assert.equal(verifyUnsubscribe("alice@genusns.com", "0".repeat(64)), false);
    assert.equal(verifyUnsubscribe("alice@genusns.com", "short"), false);
  });
});
