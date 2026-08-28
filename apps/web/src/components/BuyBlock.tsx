"use client";

import { useEffect, useRef, useState } from "react";
import { NewsletterForm } from "@/components/NewsletterForm";
import { startCheckout } from "@/lib/startCheckout";
import styles from "./BuyBlock.module.css";

export type OfferState = {
  buyable: boolean;
  hasMaster: boolean;
  hasGenome: boolean;
  smartLink: string | null;
  published: boolean;
};

export function BuyBlock({
  trackId,
  offer,
}: {
  trackId: string;
  offer: OfferState;
}) {
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stuck, setStuck] = useState(false);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const id = trackId.toLowerCase().slice(0, 6);

  useEffect(() => {
    const el = primaryRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setStuck(!entry?.isIntersecting),
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [offer.buyable, offer.hasMaster, offer.hasGenome]);

  async function buy(sku: string) {
    if (!consent) {
      setError("Confirm the digital-download line before checkout.");
      return;
    }
    setError(null);
    setBusy(sku);
    const url = await startCheckout({ kind: "track", trackId: id, sku });
    setBusy(null);
    if (!url) {
      setError("Checkout could not start.");
      return;
    }
    window.location.href = url;
  }

  if (!offer.buyable) {
    return (
      <div className={styles.block}>
        <p className={`${styles.kicker} mono`}>NOT YET PUBLIC</p>
        <p className={styles.value}>
          NOT YET PUBLIC — join the list to hear it first.
        </p>
        <NewsletterForm idPrefix={`species-${id}`} variant="footer" />
      </div>
    );
  }

  return (
    <div className={styles.block}>
      {offer.hasMaster ? (
        <button
          ref={primaryRef}
          type="button"
          className={styles.primary}
          disabled={busy !== null}
          onClick={() => void buy("master")}
        >
          {busy === "master" ? "OPENING CHECKOUT…" : "BUY MASTER — £2.99"}
        </button>
      ) : offer.hasGenome ? (
        <button
          ref={primaryRef}
          type="button"
          className={styles.primary}
          disabled={busy !== null}
          onClick={() => void buy("genome")}
        >
          {busy === "genome" ? "OPENING CHECKOUT…" : "BUILDER PACK — £1.99"}
        </button>
      ) : null}
      {offer.hasMaster ? (
        <p className={`${styles.sub} mono`}>MP3 320 + WAV · instant download</p>
      ) : offer.hasGenome ? (
        <p className={`${styles.sub} mono`}>
          law.json, compose prompt, MIDI sketch, grid/tuning/form artefacts,
          3000² cover
        </p>
      ) : null}
      <p className={styles.value}>
        {offer.hasMaster
          ? "Own the track. Instant MP3 + WAV, yours to keep and use. Streaming is free; buying gets you the files."
          : "The formal genome: the exact law, prompt and artefacts behind the master. For people who build with it."}
      </p>
      {offer.smartLink ? (
        <a
          className={styles.ghost}
          href={offer.smartLink}
          target="_blank"
          rel="noopener noreferrer"
        >
          STREAM FREE ON PLATFORMS →
        </a>
      ) : offer.published ? (
        <p className={`${styles.soon} mono`}>AVAILABLE NOW · streaming links live soon</p>
      ) : (
        <p className={`${styles.soon} mono`}>AVAILABLE NOW</p>
      )}
      <div className={styles.tertiary}>
        {offer.hasMaster && offer.hasGenome ? (
          <button
            type="button"
            className={styles.link}
            disabled={busy !== null}
            onClick={() => void buy("genome")}
          >
            {busy === "genome" ? "…" : "BUILDER PACK — £1.99"}
          </button>
        ) : null}
        {offer.hasMaster && offer.hasGenome ? (
          <button
            type="button"
            className={styles.link}
            disabled={busy !== null}
            onClick={() => void buy("bundle_track")}
          >
            {busy === "bundle_track" ? "…" : "MASTER + BUILDER PACK — £3.99"}
          </button>
        ) : null}
      </div>
      {offer.hasMaster && offer.hasGenome ? (
        <p className={`${styles.sub} mono`}>
          Builder pack: law.json, compose prompt, MIDI sketch, grid/tuning/form
          artefacts, 3000² cover
        </p>
      ) : null}
      <label className={styles.consent}>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span>
          Digital download — no refunds once downloaded.{" "}
          <a href="/terms">Terms of Use</a>. Receipts from Rondanini Publishing
          Ltd t/a 0dB_Labs.
        </span>
      </label>
      {error ? <p className={styles.error}>{error}</p> : null}
      {stuck && (offer.hasMaster || offer.hasGenome) ? (
        <div className={styles.sticky}>
          <button
            type="button"
            className={styles.primary}
            disabled={busy !== null}
            onClick={() => void buy(offer.hasMaster ? "master" : "genome")}
          >
            {offer.hasMaster ? "BUY £2.99" : "BUY £1.99"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
