#!/usr/bin/env python3
"""
ig_backlog_hook.py — post the next GENUS//NS genome to Instagram, or stop.

Cadence (this is the standard, not a burst mode):
  • At most ONE genome per UTC calendar day.
  • Oldest catalog id first, cover required, not already on Instagram.
  • If the queue is empty, stop. Do not generate a genome to fill the slot.
  • A missed day does not catch up — the next run still posts only one.
  • If a later genome is approved into catalog.json, the daily slot resumes.

COMMANDS
  python scripts/ig_backlog_hook.py list
  python scripts/ig_backlog_hook.py run --dry-run
  python scripts/ig_backlog_hook.py run
  python scripts/ig_backlog_hook.py run --all            # catch-up every eligible (uses --force)
  python scripts/ig_backlog_hook.py run --all --limit 10
  python scripts/ig_backlog_hook.py mark 00D88E

ENV
  GENUSNS_DATA   default E:/0dblabs/GenusNS/data
  IG_BURST_SLEEP_S  seconds between --all posts (default 8)
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(os.environ.get("GENUSNS_DATA", "E:/0dblabs/GenusNS/data"))
CATALOG = ROOT / "catalog.json"
COVERS = ROOT / "covers"
PACKAGES = ROOT / "packages"
READY_DIR = ROOT / "READY_FOR_DITTO"
IG_LOG = ROOT / "ig_upload_log.jsonl"
SLOT_STATE = ROOT / "ig_slot_state.json"
UPLOADER = Path(__file__).with_name("ig_uploader.py")
MAX_PER_DAY = 1
BURST_SLEEP_S = float(os.environ.get("IG_BURST_SLEEP_S", "8"))


def _log(m: str) -> None:
    line = f"[ig-hook] {m}"
    print(line, flush=True)
    try:
        log_dir = ROOT / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        with (log_dir / "ig-daily.log").open("a", encoding="utf-8") as fh:
            fh.write(f"{dt.datetime.now(dt.timezone.utc).isoformat()} {line}\n")
    except Exception:
        pass


def catalog_ids() -> list[str]:
    if not CATALOG.exists():
        return []
    ids: list[str] = []
    for e in json.loads(CATALOG.read_text("utf-8")):
        cid = e.get("canonicalId", "")
        gid = cid.split(":")[-1].upper() if ":" in cid else e.get("digest", "")[:6].upper()
        if gid:
            ids.append(gid)
    return ids


def ig_records() -> list[dict]:
    if not IG_LOG.exists():
        return []
    out = []
    for line in IG_LOG.read_text("utf-8").splitlines():
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return out


def done_ids(recs: list[dict]) -> set[str]:
    return {r.get("id", "").upper() for r in recs if r.get("ok")}


def posted_today(recs: list[dict]) -> int:
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    return sum(1 for r in recs if r.get("ok") and str(r.get("ts", "")).startswith(today))


def has_cover(gid: str) -> bool:
    return any(p.exists() for p in (
        READY_DIR / gid / "cover.jpg",
        READY_DIR / gid / "cover.png",
        COVERS / f"{gid.lower()}.png",
        COVERS / f"{gid.lower()}.jpg",
        PACKAGES / gid / "cover.png",
        PACKAGES / gid / "cover.jpg",
    ))


def eligible() -> list[str]:
    done = done_ids(ig_records())
    out = []
    for gid in catalog_ids():
        if gid in done:
            continue
        if not has_cover(gid):
            _log(f"skip {gid}: cover missing")
            continue
        out.append(gid)
    return out


def write_state(extra: dict) -> None:
    q = eligible()
    state = {
        "last_run": dt.datetime.now(dt.timezone.utc).isoformat(),
        "remaining": q,
        "remaining_count": len(q),
        "caught_up": not q,
    }
    state.update(extra)
    SLOT_STATE.write_text(json.dumps(state, indent=2), encoding="utf-8")


def cmd_list() -> None:
    recs = ig_records()
    q = eligible()
    _log(f"eligible={len(q)}  posted_today={posted_today(recs)}/{MAX_PER_DAY}  done={len(done_ids(recs))}")
    if not q:
        _log("Instagram is caught up — no genomes left to post.")
        return
    for i, gid in enumerate(q[:12]):
        _log(f"  {i+1:>3}. {gid}" + ("  <= next" if i == 0 else ""))


def cmd_mark(ids: list[str]) -> None:
    with IG_LOG.open("a", encoding="utf-8") as f:
        for gid in ids:
            f.write(json.dumps({
                "ok": True,
                "id": gid.upper(),
                "note": "manual/mark",
                "ts": dt.datetime.now(dt.timezone.utc).isoformat(),
            }) + "\n")
            _log(f"marked {gid.upper()}")


def _upload_one(gid: str, *, dry: bool, force: bool) -> int:
    cmd = [sys.executable, str(UPLOADER), "upload", gid]
    if dry:
        cmd.append("--dry-run")
    if force:
        cmd.append("--force")
    _log("exec: " + " ".join(cmd))
    return subprocess.run(cmd).returncode


def cmd_run(dry: bool, *, all_eligible: bool = False, limit: int | None = None) -> int:
    recs = ig_records()
    today_n = posted_today(recs)
    q = eligible()
    if not q:
        _log("no eligible genomes — Instagram is caught up. Stopping.")
        write_state({})
        return 0

    if all_eligible:
        batch = q if limit is None else q[: max(0, limit)]
        _log(f"burst: posting {len(batch)}/{len(q)} eligible (force=1, sleep={BURST_SLEEP_S}s)")
        ok = 0
        failed: list[str] = []
        for i, gid in enumerate(batch):
            _log(f"[{i+1}/{len(batch)}] {gid}")
            rc = _upload_one(gid, dry=dry, force=True)
            if rc != 0:
                failed.append(gid)
                _log(f"uploader exited {rc} for {gid} — continuing")
            else:
                ok += 1
            if i + 1 < len(batch) and not dry:
                time.sleep(BURST_SLEEP_S)
        write_state({
            "mode": "burst",
            "posted_ok": ok,
            "failed": failed,
            "dry": dry,
        })
        _log(f"burst done: ok={ok} failed={len(failed)} remaining={len(eligible())}")
        return 1 if failed and ok == 0 else 0

    if today_n >= MAX_PER_DAY:
        _log(f"already posted {today_n}/{MAX_PER_DAY} today (UTC) — nothing to do.")
        write_state({"skipped": "already_posted_today"})
        return 0
    gid = q[0]
    _log(f"next: {gid}  remaining_after={len(q) - 1}")
    rc = _upload_one(gid, dry=dry, force=False)
    if rc != 0:
        _log(f"uploader exited {rc} — day not consumed")
        write_state({"failed": gid, "exit": rc})
        return rc
    write_state({"last_posted": None if dry else gid})
    if dry:
        _log(f"dry-run done for {gid}")
    else:
        _log(f"posted {gid}. next run will take the following genome, or stop if none remain.")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser(description="GENUS//NS Instagram daily hook (1/UTC day, then stop).")
    sub = ap.add_subparsers(dest="cmd")
    r = sub.add_parser("run")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("--all", action="store_true", help="post every eligible genome (bypass 1/day)")
    r.add_argument("--limit", type=int, default=None, help="cap for --all")
    sub.add_parser("list")
    m = sub.add_parser("mark")
    m.add_argument("ids", nargs="+")
    a = ap.parse_args()
    if a.cmd == "list":
        cmd_list()
    elif a.cmd == "mark":
        cmd_mark(a.ids)
    else:
        sys.exit(cmd_run(
            getattr(a, "dry_run", False),
            all_eligible=getattr(a, "all", False),
            limit=getattr(a, "limit", None),
        ))


if __name__ == "__main__":
    main()
