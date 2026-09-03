#!/usr/bin/env python3
"""
ig_uploader.py — post one GENUS//NS genome cover to Instagram (feed photo).

One genome = one square cover + caption. No Reels yet. Instagram cannot
schedule via the API, so this publishes immediately.

  python scripts/ig_uploader.py login --token LONG_LIVED_TOKEN
  python scripts/ig_uploader.py login --app-id APP_ID --app-secret APP_SECRET
  python scripts/ig_uploader.py whoami
  python scripts/ig_uploader.py upload 00D88E
  python scripts/ig_uploader.py upload 00D88E --dry-run

Token lives in data/_ig_token.json (gitignored). See scripts/INSTAGRAM.md.
"""
from __future__ import annotations

import argparse
import datetime as dt
import http.server
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(os.environ.get("GENUSNS_DATA", "E:/0dblabs/GenusNS/data"))
CATALOG = ROOT / "catalog.json"
COVERS = ROOT / "covers"
PACKAGES = ROOT / "packages"
READY_DIR = ROOT / "READY_FOR_DITTO"
TOKEN = Path(os.environ.get("IG_TOKEN", ROOT / "_ig_token.json"))
APP_FILE = ROOT / "_ig_app.json"
LOG_FILE = ROOT / "ig_upload_log.jsonl"
HERE = Path(__file__).parent
CONFIG = HERE / "ig_config.json"
MAX_PER_DAY = 1
POLL_SECONDS = 45
OAUTH_PORT = 8753
OAUTH_REDIRECT = f"http://127.0.0.1:{OAUTH_PORT}/callback"
OAUTH_SCOPES = "instagram_business_basic,instagram_business_content_publish"

DEFAULTS = {
    "graph_host": "https://graph.instagram.com",
    "graph_version": "v21.0",
    "site": "https://genusns.com",
    "handle": "genus_ns",
    "tags": ["genusns", "neuralsyntax", "microtonal", "generativemusic", "0dblabs"],
}


def cfg() -> dict:
    c = dict(DEFAULTS)
    if CONFIG.exists():
        c.update(json.loads(CONFIG.read_text("utf-8")))
    return c


def log(m: str) -> None:
    print(f"[ig] {m}", flush=True)


def load_token() -> dict:
    if TOKEN.exists():
        return json.loads(TOKEN.read_text("utf-8"))
    env_tok = os.environ.get("IG_ACCESS_TOKEN", "").strip()
    env_uid = os.environ.get("IG_USER_ID", "").strip()
    if env_tok:
        return {"access_token": env_tok, "user_id": env_uid}
    sys.exit(f"missing {TOKEN} — run: python scripts/ig_uploader.py login --token …")


def save_token(tok: dict) -> None:
    TOKEN.parent.mkdir(parents=True, exist_ok=True)
    TOKEN.write_text(json.dumps(tok, indent=2), encoding="utf-8")


def graph_url(path: str, tok: dict, extra: dict | None = None, *, versioned: bool = True) -> str:
    c = cfg()
    host = (tok.get("graph_host") or c["graph_host"]).rstrip("/")
    q = {"access_token": tok["access_token"]}
    if extra:
        q.update(extra)
    prefix = f"{c['graph_version']}/" if versioned else ""
    return f"{host}/{prefix}{path.lstrip('/')}?{urllib.parse.urlencode(q)}"


def graph_get(path: str, tok: dict, extra: dict | None = None, *, versioned: bool = True) -> dict:
    url = graph_url(path, tok, extra, versioned=versioned)
    req = urllib.request.Request(url, method="GET")
    return _read_json(req)


def graph_post(path: str, tok: dict, fields: dict) -> dict:
    url = graph_url(path, tok)
    body = urllib.parse.urlencode(fields).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    return _read_json(req)


def _read_json(req: urllib.request.Request) -> dict:
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            err = json.loads(raw)
        except json.JSONDecodeError:
            err = {"error": {"message": raw, "code": e.code}}
        msg = err.get("error", {}).get("message", raw)
        code = err.get("error", {}).get("code", e.code)
        raise RuntimeError(f"Graph API {e.code} ({code}): {msg}") from e


def maybe_refresh(tok: dict) -> dict:
    obtained = tok.get("obtained_at")
    if not obtained:
        return tok
    try:
        age = dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(obtained)
    except ValueError:
        return tok
    if age < dt.timedelta(days=1):
        return tok
    try:
        data = graph_get(
            "refresh_access_token",
            tok,
            {"grant_type": "ig_refresh_token"},
            versioned=False,
        )
        if data.get("access_token"):
            tok["access_token"] = data["access_token"]
            tok["obtained_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
            save_token(tok)
            log("refreshed long-lived token")
    except Exception as e:
        log(f"token refresh skipped ({e})")
    return tok


def genome(gid: str) -> dict:
    if not CATALOG.exists():
        return {}
    for e in json.loads(CATALOG.read_text("utf-8")):
        if e.get("canonicalId", "").upper().endswith(gid.upper()) or \
           e.get("digest", "").lower().startswith(gid.lower()):
            return e
    return {}


def find_cover(gid: str) -> Path | None:
    for p in (
        READY_DIR / gid / "cover.jpg",
        READY_DIR / gid / "cover.png",
        COVERS / f"{gid.lower()}.png",
        COVERS / f"{gid.lower()}.jpg",
        PACKAGES / gid / "cover.png",
        PACKAGES / gid / "cover.jpg",
    ):
        if p.exists():
            return p
    return None


def cover_url(gid: str) -> str:
    site = cfg()["site"].rstrip("/")
    return f"{site}/api/cover/{gid.lower()}"


def law_line(g: dict) -> str:
    parts: list[str] = []
    if g.get("edo"):
        parts.append(f"{g['edo']}-EDO")
    if g.get("cycleLength"):
        parts.append(f"CYCLE {g['cycleLength']}")
    eu = g.get("euclidean") or []
    if len(eu) >= 2:
        parts.append(f"EUCLID {eu[0]}/{eu[1]}")
    bpm = g.get("bpm")
    if bpm:
        parts.append(f"{bpm:g} BPM")
    return " · ".join(parts)


def caption(gid: str) -> str:
    g = genome(gid)
    c = cfg()
    site = c["site"].rstrip("/")
    law = law_line(g)
    tags = " ".join(f"#{t.lstrip('#')}" for t in c.get("tags", []))
    lines = [
        f"GENUS//NS \u2014 {gid}",
        "",
        "Music for genres that do not exist yet. A Neural Syntax experiment in computational musical taxonomy.",
        "",
        f"GENUS//{gid}",
    ]
    if law:
        lines.append(law)
    lines += [
        "",
        f"{site}/g/{gid.lower()}",
        "",
        tags,
    ]
    return "\n".join(lines).strip()


def already_done(gid: str) -> str | None:
    if not LOG_FILE.exists():
        return None
    for line in LOG_FILE.read_text("utf-8").splitlines():
        try:
            r = json.loads(line)
        except json.JSONDecodeError:
            continue
        if r.get("ok") and r.get("id") == gid:
            return r.get("media_id") or "posted"
    return None


def posted_today() -> int:
    if not LOG_FILE.exists():
        return 0
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    n = 0
    for line in LOG_FILE.read_text("utf-8").splitlines():
        try:
            r = json.loads(line)
        except json.JSONDecodeError:
            continue
        if r.get("ok") and str(r.get("ts", "")).startswith(today):
            n += 1
    return n


def write_log(rec: dict) -> None:
    rec["ts"] = dt.datetime.now(dt.timezone.utc).isoformat()
    with LOG_FILE.open("a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")


def warm_cover(url: str) -> None:
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=60) as resp:
        if resp.status != 200:
            raise RuntimeError(f"cover URL returned {resp.status}: {url}")
        length = int(resp.headers.get("Content-Length") or 0)
        log(f"cover ready {url} ({length} bytes)")


def wait_container(tok: dict, creation_id: str) -> None:
    deadline = time.time() + POLL_SECONDS
    last = ""
    while time.time() < deadline:
        data = graph_get(creation_id, tok, {"fields": "status_code"})
        last = str(data.get("status_code") or "")
        if last == "FINISHED":
            return
        if last in {"ERROR", "EXPIRED"}:
            raise RuntimeError(f"container {creation_id} {last}")
        time.sleep(2)
    raise RuntimeError(f"container {creation_id} not ready ({last or 'no status'})")


def save_app(app_id: str, app_secret: str) -> None:
    APP_FILE.write_text(json.dumps({
        "app_id": app_id,
        "app_secret": app_secret,
        "redirect_uri": OAUTH_REDIRECT,
    }, indent=2), encoding="utf-8")
    log(f"app credentials -> {APP_FILE}")


def load_app() -> dict:
    if APP_FILE.exists():
        return json.loads(APP_FILE.read_text("utf-8"))
    return {}


def http_form(url: str, fields: dict | None = None, method: str = "POST") -> dict:
    data = urllib.parse.urlencode(fields or {}).encode("utf-8") if method == "POST" else None
    if method == "GET" and fields:
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(fields)
    req = urllib.request.Request(url, data=data, method=method)
    if method == "POST":
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
    return _read_json(req)


def wait_for_oauth_code() -> str:
    box: dict[str, str] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            code = (qs.get("code") or [""])[0].replace("#_", "")
            err = (qs.get("error_description") or qs.get("error") or [""])[0]
            if code:
                box["code"] = code
                body = b"<html><body>GENUS//NS Instagram login ok. You can close this tab.</body></html>"
            else:
                box["error"] = err or "no code"
                body = f"<html><body>Login failed: {box['error']}</body></html>".encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args) -> None:
            return

    httpd = http.server.HTTPServer(("127.0.0.1", OAUTH_PORT), Handler)
    httpd.timeout = 180
    while "code" not in box and "error" not in box:
        if not httpd.handle_request():
            break
    httpd.server_close()
    if "code" in box:
        return box["code"]
    sys.exit(f"oauth failed: {box.get('error', 'timeout')}")


def exchange_code(app_id: str, app_secret: str, code: str) -> str:
    short = http_form("https://api.instagram.com/oauth/access_token", {
        "client_id": app_id,
        "client_secret": app_secret,
        "grant_type": "authorization_code",
        "redirect_uri": OAUTH_REDIRECT,
        "code": code,
    })
    data = short.get("data")
    if isinstance(data, list) and data:
        short_token = data[0].get("access_token", "")
    else:
        short_token = short.get("access_token", "")
    if not short_token:
        sys.exit(f"no short-lived token: {short}")
    long = http_form(
        "https://graph.instagram.com/access_token",
        {
            "grant_type": "ig_exchange_token",
            "client_secret": app_secret,
            "access_token": short_token,
        },
        method="GET",
    )
    token = long.get("access_token") or short_token
    if not token:
        sys.exit(f"no long-lived token: {long}")
    return token


def cmd_oauth(app_id: str, app_secret: str) -> None:
    save_app(app_id, app_secret)
    q = urllib.parse.urlencode({
        "client_id": app_id,
        "redirect_uri": OAUTH_REDIRECT,
        "response_type": "code",
        "scope": OAUTH_SCOPES,
        "enable_fb_login": "0",
        "force_authentication": "1",
    })
    url = f"https://www.instagram.com/oauth/authorize?{q}"
    log("add this exact redirect URI in the Meta app (Instagram > API setup with Instagram login):")
    log(f"  {OAUTH_REDIRECT}")
    log("opening Instagram login — grant basic + content publish as @genus_ns")
    webbrowser.open(url)
    code = wait_for_oauth_code()
    token = exchange_code(app_id, app_secret, code)
    cmd_login(token)


def cmd_login(token: str) -> None:
    token = token.strip()
    if not token:
        sys.exit("pass --token, or --app-id and --app-secret")
    tok = {
        "access_token": token,
        "graph_host": cfg()["graph_host"],
        "obtained_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    me = graph_get("me", tok, {"fields": "user_id,username,account_type"})
    tok["user_id"] = str(me.get("user_id") or me.get("id") or "")
    tok["username"] = me.get("username", "")
    tok["account_type"] = me.get("account_type", "")
    if not tok["user_id"]:
        sys.exit(f"login did not return a user id: {me}")
    save_token(tok)
    log(f"authorized @{tok['username']} id={tok['user_id']} type={tok['account_type']}")
    log(f"token -> {TOKEN}")


def cmd_whoami() -> None:
    tok = maybe_refresh(load_token())
    me = graph_get("me", tok, {"fields": "user_id,username,account_type,name"})
    log(json.dumps(me, indent=2))


def cmd_upload(gid: str, dry: bool, force: bool) -> None:
    gid = gid.upper()
    if (mid := already_done(gid)):
        log(f"{gid} already on Instagram ({mid}) — skipping.")
        return
    if not force and posted_today() >= MAX_PER_DAY:
        log(f"already posted {MAX_PER_DAY} genome today (UTC) — skipping.")
        sys.exit(0)
    if not find_cover(gid):
        sys.exit(f"no cover for {gid}")
    if not genome(gid):
        sys.exit(f"{gid} is not in catalog.json")
    image = cover_url(gid)
    text = caption(gid)
    log(f"next {gid}")
    log(f"image {image}")
    if dry:
        log("caption:\n" + text)
        log("dry-run: not published")
        return
    warm_cover(image)
    tok = maybe_refresh(load_token())
    uid = tok.get("user_id")
    if not uid:
        sys.exit("token file has no user_id — run login again")
    container = graph_post(f"{uid}/media", tok, {
        "image_url": image,
        "caption": text,
        "alt_text": f"GENUS//NS — {gid} genome-wheel cover",
    })
    creation_id = container.get("id")
    if not creation_id:
        raise RuntimeError(f"no creation_id: {container}")
    log(f"container {creation_id}")
    wait_container(tok, creation_id)
    published = graph_post(f"{uid}/media_publish", tok, {"creation_id": creation_id})
    media_id = published.get("id")
    permalink = ""
    try:
        info = graph_get(str(media_id), tok, {"fields": "permalink,shortcode"})
        permalink = info.get("permalink") or ""
    except Exception as e:
        log(f"permalink lookup failed ({e})")
    write_log({
        "ok": True,
        "id": gid,
        "media_id": media_id,
        "creation_id": creation_id,
        "url": permalink,
        "image_url": image,
    })
    log(f"done: {gid} -> {permalink or media_id}")


def main() -> None:
    ap = argparse.ArgumentParser(description="GENUS//NS Instagram uploader (one cover post).")
    sub = ap.add_subparsers(dest="cmd", required=True)
    lg = sub.add_parser("login")
    lg.add_argument("--token")
    lg.add_argument("--app-id")
    lg.add_argument("--app-secret")
    sub.add_parser("whoami")
    up = sub.add_parser("upload")
    up.add_argument("genome")
    up.add_argument("--dry-run", action="store_true")
    up.add_argument("--force", action="store_true", help="bypass the 1/UTC-day cap")
    a = ap.parse_args()
    if a.cmd == "login":
        app_id = a.app_id or load_app().get("app_id")
        app_secret = a.app_secret or load_app().get("app_secret")
        if a.token:
            cmd_login(a.token)
        elif app_id and app_secret:
            cmd_oauth(app_id, app_secret)
        else:
            sys.exit("login needs --token, or --app-id and --app-secret (see scripts/INSTAGRAM.md)")
    elif a.cmd == "whoami":
        cmd_whoami()
    else:
        cmd_upload(a.genome, a.dry_run, a.force)


if __name__ == "__main__":
    main()
