# Obsidian Tunes

A lightweight, audio-only streaming PWA (ytify-style) that runs 100% client-side. It never embeds a YouTube player and never contacts `youtube.com` / `ytimg.com` — search, metadata, thumbnails and audio all come through public **Piped** / **Invidious** API instances, with automatic fallback between them.

Stack: vanilla HTML/CSS/ES modules. No build step.

```
index.html   style.css   app.js   manifest.json   sw.js   .nojekyll
icons/       icon.svg, icon-192.png, icon-512.png, maskable-512.png
```

## Deploy to GitHub Pages

1. **Create a repo** (e.g. `ytm`) and put these files at the **repository root** (`index.html` must be at the top level).
2. Commit and push to `main`:
   ```bash
   git add . && git commit -m "Obsidian Tunes" && git push origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: "Deploy from a branch"**, Branch: `main`, folder `/ (root)` → **Save**.
4. After ~1 minute the app is live at `https://<username>.github.io/<repo-name>/` (a user/org site named `<username>.github.io` is served from `/`).
5. Open it in Chrome/Edge/Safari and use **Install app / Add to Home Screen**.

### Project-subdirectory paths
The site is served from `/<repo-name>/`, not `/`. Everything here is already relative, so nothing needs changing:
- HTML uses `./style.css`, `./app.js`, `./manifest.json`, `./icons/…` (never `/style.css`).
- `manifest.json` uses `"start_url": "./"`, `"scope": "./"` and `./icons/…`.
- The service worker is registered as `./sw.js`, so its scope is the repo subfolder, and it precaches `./`-relative URLs.

If you add files, keep using `./` paths. `.nojekyll` disables Jekyll processing. To test locally you must use HTTP (ES modules and service workers don't work from `file://`): `python3 -m http.server 8080`, then open `http://localhost:8080`.

When you change shell files, bump `VERSION` in `sw.js` so installed clients pick up the update.

## Using it
- **Search** by text, or paste a video link/ID to play it directly (only parsed locally).
- **Settings (gear)**: test instance latency, choose the active instance, add a custom Piped (API URL) or Invidious (root URL) instance, pick audio quality, export/import backups.
- If the active instance fails, the rest are tried automatically. If a stream URL expires mid-song, a fresh URL is fetched and playback resumes at the same position.
- Shortcuts: `Space` play/pause, `←/→` seek 5 s, `N`/`P` next/prev, `M` mute.

## Caveats
Public Piped/Invidious instances are volunteer-run; they go offline, rate-limit, or drop CORS headers without notice, and YouTube periodically breaks them. If search or playback fails everywhere, add a working instance (or your own self-hosted one) in Settings. Instance lists in `app.js` (`DEFAULT_INSTANCES`) are easy to edit.

## If instances are blocked on your network
The app ships with 20 built-in instances on many different domains and, on startup (and via **Settings → Update list from GitHub**), re-downloads the current public instance lists from `raw.githubusercontent.com` (TeamPiped and iv-org docs), so it keeps working when GitHub is reachable but specific instance domains are not. The extraction itself still needs a Piped/Invidious server somewhere: GitHub Pages cannot do it. If every public instance is blocked for you, self-host Piped (e.g. on a free VPS/Docker) and add its API URL in Settings.

## Google Drive music via Apps Script (no API key)
1. Go to https://script.google.com → New project → paste `drive-script/Code.gs`. Set `FOLDER_ID` (the part after `/folders/` in your Drive folder URL). Optional: set `TOKEN` and add `?token=…` to the URL you paste in the app.
2. **Deploy → New deployment → Web app**; Execute as **Me**; Who has access **Anyone**. Authorize when asked.
3. Copy the `…/exec` URL, paste it in the app under Settings → My Google Drive music. Keep real values out of the repo.
