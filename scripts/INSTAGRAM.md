# GENUS//NS Instagram

One square cover per genome, **one genome per UTC day**. When the catalog
has nothing left unpublished, the hook stops. It does not generate a species
to fill the slot. A missed day does not catch up — the next run still posts
one. If a later genome is approved into `catalog.json`, the daily slot resumes.

Account: [instagram.com/genus_ns](https://www.instagram.com/genus_ns)

```bash
python scripts/ig_backlog_hook.py list
python scripts/ig_backlog_hook.py run --dry-run
python scripts/ig_backlog_hook.py run                 # one per UTC day
python scripts/ig_backlog_hook.py run --all           # catch-up every eligible cover
python scripts/ig_backlog_hook.py run --all --limit 10
```

`daily_autonomy.py` posts each newly generated genome with `--force` once
`data/_ig_token.json` exists. The daily task covers any leftover queue.

Windows task (after login works):

```powershell
powershell -File scripts/register_ig_daily_task.ps1
```

Task name: `GenusNS-InstagramDaily`. 09:00 local. Instagram has no `publishAt`,
so this posts immediately. Meta caps ~50 Content Publishing posts / 24h —
`--all` sleeps between posts; split large catch-ups across days if needed.

## Files
- `scripts/ig_uploader.py` — Graph API cover post.
- `scripts/ig_backlog_hook.py` — 1/UTC-day gate, then stop.
- `scripts/ig_config.json` — site, handle, tags.
- `data/_ig_token.json` — long-lived token (off git).
- `data/ig_upload_log.jsonl` — posted ids (off git).
- `data/ig_slot_state.json` — last run / remaining queue (off git).

## One-time setup
1. Convert **@genus_ns** to a Professional account (Creator is enough). **Done.**
2. Create a Meta app (type **Business**) at
   [developers.facebook.com](https://developers.facebook.com/apps/).
3. Add the **Instagram** product → **API setup with Instagram login**.
4. Valid OAuth redirect URI (exact):
   `http://127.0.0.1:8753/callback`
5. Permissions: `instagram_business_basic`, `instagram_business_content_publish`.
   In development mode, add the Facebook user that owns @genus_ns as an Instagram tester.
6. Copy the app ID and app secret, then:

```bash
python scripts/ig_uploader.py login --app-id APP_ID --app-secret APP_SECRET
python scripts/ig_uploader.py whoami
```

Or paste a long-lived token from the dashboard **Generate token** button:

```bash
python scripts/ig_uploader.py login --token LONG_LIVED_TOKEN
```

Media is fetched by Meta from `https://genusns.com/api/cover/<id>`. Covers
must stay publicly reachable.

Do not Playwright-post to instagram.com. The Graph API is the publishing path.
