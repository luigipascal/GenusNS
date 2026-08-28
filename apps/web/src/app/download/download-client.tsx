"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import styles from "../doc.module.css";

type Summary = {
  id: string;
  kind: string;
  status: string;
  trackId: string | null;
  sku: string | null;
  serviceId: string | null;
  downloadAvailable: boolean;
  downloadUrl: string | null;
  downloadExpiresAt: string | null;
  files?: string[];
  email: string | null;
};

export default function DownloadClient() {
  const params = useSearchParams();
  const sessionId = params.get("session_id");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);

  useEffect(() => {
    if (!sessionId) {
      setPending(false);
      setError("Missing session");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/checkout/session?session_id=${encodeURIComponent(sessionId)}`,
        );
        const data = (await res.json()) as {
          order?: Summary;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? "Lookup failed");
        if (!cancelled) setSummary(data.order ?? null);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Lookup failed");
        }
      } finally {
        if (!cancelled) setPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const isSet =
    summary?.sku === "set_20" || summary?.sku === "full_catalogue";

  return (
    <main className={styles.doc}>
      <header className={styles.bar}>
        <Link href="/" className="mono">
          GENUS//NS
        </Link>
        <span className="mono">DOWNLOAD</span>
      </header>

      <h1>Your download is ready.</h1>
      <p className={styles.lede}>
        Instant files. We&apos;ve emailed a permanent link
        {summary?.email ? ` to ${summary.email}` : ""}. Receipts from Rondanini
        Publishing Ltd t/a 0dB_Labs.
      </p>

      {pending && <p className="mono">Confirming…</p>}
      {error && <p className={styles.footNote}>{error}</p>}

      {summary && (
        <ol className={styles.stages}>
          <li>
            <h2 className="mono">ORDER</h2>
            <p>
              {summary.id} · {summary.sku ?? summary.kind} · {summary.status}
            </p>
          </li>
          {summary.files && summary.files.length > 0 ? (
            <li>
              <h2 className="mono">FILES</h2>
              <ul>
                {summary.files.map((file) => (
                  <li key={file}>{file}</li>
                ))}
              </ul>
            </li>
          ) : null}
          {summary.downloadUrl ? (
            <li>
              <h2 className="mono">DOWNLOAD</h2>
              <p>
                <a href={summary.downloadUrl}>Download now</a>
                {summary.downloadExpiresAt
                  ? ` · this link expires ${summary.downloadExpiresAt}`
                  : ""}
              </p>
              <p>We&apos;ve emailed a permanent link.</p>
            </li>
          ) : null}
          {summary.kind === "service" ? (
            <li>
              <h2 className="mono">NEXT</h2>
              <p>
                We will contact you to deliver the commission. No automatic
                download for service orders.
              </p>
            </li>
          ) : null}
          {summary.kind === "track" && !isSet ? (
            <li>
              <h2 className="mono">A SET OF 20</h2>
              <p>
                Get a set of 20 for £24.99 — you&apos;ve bought 1. Add
                nineteen more to the shortlist. Want a few? Buy each one
                separately.
              </p>
              <p>
                <Link href="/catalogue#set-20">CHOOSE 20 — £24.99</Link>
              </p>
            </li>
          ) : null}
        </ol>
      )}

      <p className={styles.footNote}>
        <Link href="/catalogue">Catalogue</Link>
        {" · "}
        <Link href="/terms">Terms</Link>
      </p>
    </main>
  );
}
