# Q.Aggregator · every DJ set

Every new DJ set from Mixcloud, SoundCloud and YouTube in one place. Follow DJs, search by DJ, venue, festival or radio show, and play sets through each platform's own player, with tracklists you can tap to jump to a track.

No audio is stored or re-hosted. The app keeps a catalogue of links and details; every set streams from the platform that hosts it.

## How it works

- `scripts/fetch.mjs` runs every 30 minutes on GitHub. It reads the sources in `data/sources.json` (YouTube channels, Mixcloud accounts, SoundCloud accounts), keeps long-form sets that name a DJ in `data/djs.json` (radio shows are always kept), and writes `data/sets.json`.
- The app (`index.html`, `app.js`, `player.js`) is a plain website that installs to a phone's home screen. Follows and saved sets live on the phone.
- GitHub Pages hosts it for free.

## Set it up (about 15 minutes, no coding)

1. **GitHub account.** Sign up free at github.com.
2. **New repository.** Click **+ → New repository**. Name it `jetset-sets`, choose **Public**, tick **Add a README**, create it.
3. **Upload the files.** In the repository, **Add file → Upload files**, drag in everything from this folder, and commit.
   The folder `.github` is hidden on a Mac. If it didn't upload, use **Add file → Create new file**, type `.github/workflows/update.yml` as the name, paste the contents of that file from this folder, and commit.
4. **Turn on hosting.** **Settings → Pages → Source: GitHub Actions.**
5. **First run.** **Actions** tab → enable workflows if asked → **Update catalogue and publish → Run workflow.** When it turns green, the site is live at `https://<your-username>.github.io/jetset-sets/`.
6. **Check the sources.** Open the finished run, then the **Fetch new sets** step. Each source shows `ok` with a count, or `FAIL` with the reason.
7. **On your iPhone.** Open the site in Safari → **Share → Add to Home Screen.**

### Optional: a free YouTube key (recommended)

Without it, YouTube sets have no length, so short clips can slip in, and sources listed only by `@handle` can't be read.

1. console.cloud.google.com → create a project → **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. **Credentials → Create credentials → API key.** Restrict it to YouTube Data API v3.
3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, name `YOUTUBE_API_KEY`, paste the key.

The fetch uses about 2 of the 10,000 free daily units per run.

### Optional: your own domain

**Settings → Pages → Custom domain**, enter `sets.jetset.dj` (or `jetset.dj`), then add the DNS record GitHub shows at your domain registrar.

## Add DJs and sources

- **A DJ:** add a line to `data/djs.json`: `{"id": "kerri-chandler", "name": "Kerri Chandler", "genre": "House"}`. Add `"aliases"` for other spellings.
- **A YouTube channel:** in `data/sources.json`, `{"name": "Boiler Room", "platform": "youtube", "kind": "channel", "channelId": "UC…"}` or `"handle": "@boilerroom"` (handle needs the YouTube key).
- **A Mixcloud account:** `{"name": "NTS Radio", "platform": "mixcloud", "kind": "radio", "user": "NTSRadio"}` (the name after mixcloud.com/).
- **A SoundCloud account:** `{"name": "…", "platform": "soundcloud", "kind": "dj", "dj": "amelie-lens", "userId": "12345"}`. The numeric id appears in the account's RSS link.
- `kind`: `channel` keeps only sets naming a known DJ; `radio` keeps every show; `dj` is one DJ's own account (set `"dj"` to their id).

Edit the file on github.com (pencil icon) and commit. The next run picks it up.

## Limits in this version

- YouTube sets play as video and pause when the phone locks (YouTube's rules). The set page offers a hand-off to the YouTube app at the same moment.
- iPhone may need one tap on the platform's own play button to start sound.
- New-set alerts appear as dots in the app; push notifications come in the next version.
- Gigs and tickets from jetset.dj aren't connected yet.

## Test

`node scripts/test.mjs` checks the parsers and runs one fetch against the sample feeds in `scripts/fixtures`.
