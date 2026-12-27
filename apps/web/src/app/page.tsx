"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  createGenomeVisualProfile,
  getFeaturedExperiment,
  renderGenomeGlyphSvg,
  type ExperimentLaw,
} from "@genusns/genome-visuals";
import { NewsletterForm } from "@/components/NewsletterForm";
import { LEGAL } from "@/lib/legal";
import styles from "./page.module.css";

export default function HomePage() {
  const [experiment, setExperiment] = useState<ExperimentLaw>(
    getFeaturedExperiment,
  );
  const profile = useMemo(
    () => createGenomeVisualProfile(experiment),
    [experiment],
  );
  const [stage, setStage] = useState(0);

  useEffect(() => {
    void fetch("/api/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (d: {
          experiments?: ExperimentLaw[];
          status?: Record<
            string,
            { published?: boolean; publishedAt?: string | null }
          >;
        } | null) => {
          if (!d?.experiments?.length) return;
          const published = d.experiments.filter((e) => {
            const id = e.digest.slice(0, 6).toUpperCase();
            return d.status?.[id]?.published;
          });
          const latest = [...published].sort((a, b) => {
            const da =
              d.status?.[a.digest.slice(0, 6).toUpperCase()]?.publishedAt ?? "";
            const db =
              d.status?.[b.digest.slice(0, 6).toUpperCase()]?.publishedAt ?? "";
            return db.localeCompare(da);
          })[0];
          if (latest) setExperiment(latest);
        },
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setStage(1), 400),
      window.setTimeout(() => setStage(2), 1100),
      window.setTimeout(() => setStage(3), 1800),
      window.setTimeout(() => setStage(4), 2400),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const glyph = renderGenomeGlyphSvg(profile, {
    size: 340,
    animate: stage >= 2,
    title: profile.canonicalId,
  });

  return (
    <main
      className={styles.field}
      data-stage={stage}
      style={
        {
          "--gns-accent": profile.palette.primaryAccent,
          "--gns-accent-2": profile.palette.secondaryAccent,
          "--gns-accent-muted": profile.palette.mutedAccent,
        } as CSSProperties
      }
    >
      <p className={`${styles.mark} mono`} data-show={stage >= 1}>
        GENUS//NS
      </p>
      <p className={`${styles.imprint} mono`} data-show={stage >= 1}>
        RONDANINI PUBLISHING LTD T/A 0DB_LABS
      </p>
      <div
        className={styles.structure}
        data-show={stage >= 2}
        dangerouslySetInnerHTML={{ __html: glyph }}
      />
      <h1 className={styles.line} data-show={stage >= 3}>
        MUSIC FOR GENRES
        <br />
        THAT DO NOT EXIST YET
      </h1>
      <p className={`${styles.sub} mono`} data-show={stage >= 3}>
        A NEURAL SYNTAX EXPERIMENT
        <br />
        IN COMPUTATIONAL MUSICAL TAXONOMY
        <br />
        PUBLISHED UNDER 0DB_LABS
      </p>
      <nav className={styles.actions} data-show={stage >= 4}>
        <a href="https://rondanini.com/shop?category=music&q=GENUS" className={styles.action}>
          SHOP
        </a>
        <Link href="/catalogue" className={styles.action}>
          CATALOGUE
        </Link>
        <a href="https://rondanini.com/shop?category=music&product=genus-set-20" className={styles.action}>
          A SET OF 20 — £24.99
        </a>
        <Link href="/registry" className={styles.action}>
          ENTER THE REGISTRY
        </Link>
        <Link href={`/g/${experiment.digest.slice(0, 6)}`} className={styles.action}>
          LISTEN
        </Link>
        <Link href="/about" className={styles.action}>
          ABOUT
        </Link>
        <Link href="/services" className={styles.action}>
          SERVICES
        </Link>
        <Link href="/method" className={styles.action}>
          METHOD
        </Link>
        <Link href="/podcast" className={styles.action}>
          PODCAST
        </Link>
        <a
          href={LEGAL.forumUrl}
          className={styles.action}
          rel="noopener noreferrer"
          target="_blank"
        >
          FORUM
        </a>
        <a
          href={LEGAL.youtubeUrl}
          className={styles.action}
          rel="noopener noreferrer"
          target="_blank"
        >
          YOUTUBE
        </a>
      </nav>
      <div className={styles.dispatch} data-show={stage >= 4}>
        <NewsletterForm idPrefix="home" variant="hero" />
      </div>
      <p className={`${styles.species} mono`} data-show={stage >= 4}>
        THE CURRENT SPECIES · {profile.canonicalId} · {profile.radialSegments}
        -EDO · CYCLE {profile.pulseCount} · EUCLID {experiment.euclidean[0]}/
        {experiment.euclidean[1]}
      </p>
    </main>
  );
}
