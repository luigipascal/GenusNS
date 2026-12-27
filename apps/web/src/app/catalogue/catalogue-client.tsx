"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ExperimentLaw } from "@genusns/genome-visuals";
import { LEGAL } from "@/lib/legal";
import { startCheckout } from "@/lib/startCheckout";
import styles from "./catalogue.module.css";

type PubStatus = {
  published: boolean;
  inBacklog: boolean;
  publishedAt: string | null;
  smartLink?: string | null;
  buyable?: boolean;
  hasMaster?: boolean;
  hasGenome?: boolean;
};

type Filter = "all" | "listen" | "queue";

function shortOf(e: ExperimentLaw): string {
  return e.digest.slice(0, 6).toUpperCase();
}

function availability(s: PubStatus | undefined): Filter {
  if (s?.buyable) return "listen";
  return "queue";
}

function statusLabel(s: PubStatus | undefined): string {
  if (s?.buyable && s.smartLink) return "AVAILABLE NOW";
  if (s?.buyable) return "AVAILABLE NOW · streaming links live soon";
  return "NOT YET PUBLIC";
}

export function CatalogueClient() {
  const [experiments, setExperiments] = useState<ExperimentLaw[]>([]);
  const [status, setStatus] = useState<Record<string, PubStatus>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<"id" | "edo" | "bpm">("id");
  const [buying, setBuying] = useState<string | null>(null);
  const SET_SIZE = 20;
  const SET_KEY = "genusns.set20";
  const [picked, setPicked] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(
        window.localStorage.getItem(SET_KEY) ?? "[]",
      ) as unknown;
      if (!Array.isArray(saved)) return [];
      return saved
        .map((id) =>
          String(id)
            .replace(/[^a-fA-F0-9]/g, "")
            .slice(0, 6)
            .toUpperCase(),
        )
        .filter((id) => id.length === 6)
        .slice(0, SET_SIZE);
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SET_KEY, JSON.stringify(picked));
    } catch {
      /* ignore */
    }
  }, [picked]);

  useEffect(() => {
    void fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            experiments?: ExperimentLaw[];
            status?: Record<string, PubStatus>;
          } | null,
        ) => {
          if (d?.experiments?.length) setExperiments(d.experiments);
          if (d?.status) setStatus(d.status);
        },
      )
      .catch(() => undefined);
  }, []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = experiments.filter((e) => {
      const st = status[shortOf(e)];
      if (filter !== "all" && availability(st) !== filter) return false;
      if (!q) return true;
      const blob = [
        e.digest,
        e.name,
        e.canonicalId,
        String(e.edo),
        String(e.cycleLength),
        String(e.bpm),
        e.rhythmRule ?? "",
        e.nearestKnown ?? "",
        (e.form.nodes ?? []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
    list = [...list].sort((a, b) => {
      if (sort === "edo") return a.edo - b.edo;
      if (sort === "bpm") return a.bpm - b.bpm;
      return shortOf(a).localeCompare(shortOf(b));
    });
    return list;
  }, [experiments, status, query, filter, sort]);

  const listenCount = experiments.filter(
    (e) => status[shortOf(e)]?.buyable,
  ).length;
  const required = Math.min(SET_SIZE, Math.max(listenCount, 1));
  const setReady = picked.length === required && listenCount > 0;

  function togglePick(id: string) {
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= required) return cur;
      return [...cur, id];
    });
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}>
        <p className={`${styles.brand} mono`}>
          <Link href="/">GENUS//NS</Link>
          <span aria-hidden="true"> / </span>
          <span>Catalogue</span>
        </p>
        <nav className={`${styles.nav} mono`}>
          <a href="https://rondanini.com/shop?category=music&q=GENUS">Rondanini Store</a>
          <Link href="/registry">Registry map</Link>
          <Link href="/about">About</Link>
          <a href={LEGAL.forumUrl} rel="noopener noreferrer" target="_blank">
            Forum
          </a>
          <a href={LEGAL.youtubeUrl} rel="noopener noreferrer" target="_blank">
            YouTube
          </a>
        </nav>
      </header>

      <section className={styles.intro}>
        <h1>All species</h1>
        <p>
          Each box is one genome: cover grown from the law, then the numbers
          that define the music. Buy the master to keep the files. Streaming
          stays free.
        </p>
      </section>

      {listenCount > 0 ? (
        <section id="set-20" className={styles.bundle}>
          <div>
            <p className={`${styles.bundleKicker} mono`}>A SET OF 20</p>
            <h2>
              Build a set of {required} — master + builder pack — £24.99
            </h2>
            <p>
              ADD TO SET is a shortlist. It unlocks one checkout at{" "}
              {required}. Want three? Buy them separately, three times.{" "}
              <s>~£80 bought separately.</s>
              <br />
              {picked.length} / {required} toward the set
              {picked.length ? ` · ${picked.join(" · ")}` : ""}
              {picked.length > 0 && picked.length < required ? (
                <>
                  {" · "}
                  <button
                    type="button"
                    className={styles.pick}
                    onClick={() => setPicked([])}
                  >
                    Clear shortlist
                  </button>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            className={styles.bundleBuy}
            disabled={!setReady || buying === "set"}
            onClick={() => {
              setBuying("set");
              void startCheckout({
                kind: "catalogue",
                sku: "set_20",
                trackIds: picked,
              }).then((url) => {
                setBuying(null);
                if (url) window.location.href = url;
              });
            }}
          >
            {buying === "set"
              ? "OPENING…"
              : setReady
                ? "BUY SET OF 20 — £24.99"
                : `${required - picked.length} MORE TO UNLOCK £24.99`}
          </button>
        </section>
      ) : null}

      <div className={styles.controls}>
        <label className={styles.search}>
          <span className="mono">Search</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="id, EDO, cycle, gamelan…"
          />
        </label>
        <div className={`${styles.pills} mono`} role="group" aria-label="Filter">
          {(
            [
              ["all", `All (${experiments.length})`],
              ["listen", `Available (${listenCount})`],
              ["queue", "Not yet public"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={filter === id ? styles.on : undefined}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className={`${styles.sort} mono`}>
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="id">Id</option>
            <option value="edo">EDO</option>
            <option value="bpm">BPM</option>
          </select>
        </label>
      </div>

      {experiments.length === 0 ? (
        <p className={`${styles.empty} mono`}>Loading catalogue…</p>
      ) : rows.length === 0 ? (
        <p className={`${styles.empty} mono`}>No species match.</p>
      ) : (
        <ul className={styles.grid}>
          {rows.map((e) => {
            const id = shortOf(e);
            const st = status[id];
            const eu = e.euclidean ?? [0, 0];
            return (
              <li
                key={e.digest}
                className={
                  picked.includes(id) ? `${styles.card} ${styles.cardOn}` : styles.card
                }
              >
                <Link href={`/g/${id}`} className={styles.coverLink}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/cover/${id}`}
                    alt={`${id} cover — GENUS//NS`}
                    width={640}
                    height={640}
                    onError={(ev) => {
                      ev.currentTarget.style.display = "none";
                    }}
                  />
                  <span className={`${styles.badge} mono`}>
                    {statusLabel(st)}
                  </span>
                </Link>
                <div className={styles.body}>
                  <h2>
                    <Link href={`/g/${id}`}>{id}</Link>
                  </h2>
                  <p className={styles.name}>{e.name}</p>
                  <dl className={`${styles.spec} mono`}>
                    <div>
                      <dt>EDO</dt>
                      <dd>{e.edo}</dd>
                    </div>
                    <div>
                      <dt>Cycle</dt>
                      <dd>{e.cycleLength}</dd>
                    </div>
                    <div>
                      <dt>BPM</dt>
                      <dd>{Math.round(e.bpm)}</dd>
                    </div>
                    <div>
                      <dt>Euclid</dt>
                      <dd>
                        {eu[0]}/{eu[1]}
                      </dd>
                    </div>
                    <div>
                      <dt>Tonic</dt>
                      <dd>{Math.round(e.tonicHz)} Hz</dd>
                    </div>
                    <div>
                      <dt>Events</dt>
                      <dd>{e.eventCount}</dd>
                    </div>
                  </dl>
                  <p className={styles.rule}>
                    {e.rhythmRule ??
                      `Euclidean(${eu[0]},${eu[1]}) · ${e.edo}-EDO`}
                  </p>
                  {e.form.nodes?.length ? (
                    <p className={`${styles.form} mono`}>
                      {e.form.nodes.join(" → ")}
                    </p>
                  ) : null}
                  {e.nearestKnown ? (
                    <p className={`${styles.near} mono`}>
                      nearest known · {e.nearestKnown.replaceAll("_", " ")}
                      {typeof e.noveltyDistance === "number"
                        ? ` · Δ ${e.noveltyDistance.toFixed(3)}`
                        : ""}
                    </p>
                  ) : null}
                  <div className={styles.actions}>
                    {st?.buyable ? (
                      <button
                        type="button"
                        className={picked.includes(id) ? styles.pickOn : styles.pick}
                        onClick={() => togglePick(id)}
                      >
                        {picked.includes(id) ? "IN SET" : "ADD TO SET"}
                      </button>
                    ) : null}
                    <Link href={`/g/${id}?mode=listen`}>Preview</Link>
                    {st?.smartLink ? (
                      <a
                        href={st.smartLink}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Stream
                      </a>
                    ) : (
                      <span className={styles.muted}>
                        {st?.buyable ? "Stream soon" : "Not yet public"}
                      </span>
                    )}
                    {st?.hasMaster ? (
                      <button
                        type="button"
                        className={styles.buy}
                        disabled={buying === id}
                        onClick={() => {
                          setBuying(id);
                          void startCheckout({
                            kind: "track",
                            trackId: id,
                            sku: "master",
                          }).then((url) => {
                            setBuying(null);
                            if (url) window.location.href = url;
                          });
                        }}
                      >
                        {buying === id ? "…" : "BUY £2.99"}
                      </button>
                    ) : st?.hasGenome ? (
                      <button
                        type="button"
                        className={styles.buy}
                        disabled={buying === id}
                        onClick={() => {
                          setBuying(id);
                          void startCheckout({
                            kind: "track",
                            trackId: id,
                            sku: "genome",
                          }).then((url) => {
                            setBuying(null);
                            if (url) window.location.href = url;
                          });
                        }}
                      >
                        {buying === id ? "…" : "BUY £1.99"}
                      </button>
                    ) : (
                      <span className={styles.muted}>Not yet public</span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
