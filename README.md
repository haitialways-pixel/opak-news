# Opak News

Mobile-first Haiti news digest (**Opak News**): 1440-style *Need to Know* + *In the Know*, Haitian Creole primary with French on every story, featured video from Obelika’s YouTube channel, and a story detail page with an ad slot under the brief.


## Stack

- **Vite + React + TypeScript** SPA
- **React Router** for `/` and `/story/:id`
- **Cloudflare Workers Static Assets** (`wrangler` → `dist/`)

## Quick start

```bash
npm install
npm run dev
```

Open the local URL Vite prints (usually `http://localhost:5173`).

```bash
npm run build
npm run preview
```

## Deploy (Cloudflare)

```bash
npx wrangler login   # once, in a browser-capable environment
npm run deploy       # build + wrangler deploy
```

Config: `wrangler.jsonc` (assets from `./dist`, SPA `not_found_handling`).

## Obelika YouTube

Edit `src/config.ts` (or set Vite env vars):

| Key | Default |
| --- | --- |
| `OBELIKA_YOUTUBE_URL` / `VITE_OBELIKA_YOUTUBE_URL` | `https://www.youtube.com/@Obelika` |
| `OBELIKA_YOUTUBE_CHANNEL_ID` / `VITE_OBELIKA_YOUTUBE_CHANNEL_ID` | `UCRii3A1yALqUcgYj4ZcssBQ` |
| `OBELIKA_FEATURED_VIDEO_ID` / `VITE_OBELIKA_FEATURED_VIDEO_ID` | `pizXYbI97jc` (Featured Video embeds this pinned video; set empty to fall back to the uploads playlist) |

The front page embeds the channel **uploads playlist** (`UC…` → `UU…`) so the latest uploads appear without hard-coding a video id.

Optional `.env`:

```env
VITE_OBELIKA_YOUTUBE_URL=https://www.youtube.com/@Obelika
VITE_OBELIKA_YOUTUBE_CHANNEL_ID=UCRii3A1yALqUcgYj4ZcssBQ
```

## Content model

Stories live in `src/data/stories.ts` (always set `publishedAt` date and `publishedTime` ISO with -04:00; the Nouveau badge lasts 24h after `publishedTime`):

- `tier`: `need-to-know` | `quick-hit`
- `topic`: politics, development, tech, commerce, security, society
- `headline` / `brief`: `{ ht, fr }`
- `isManual`: reserved for editor-pushed stories
- `isSample`: marks placeholder copy

Topics: `src/data/topics.ts`.

## App map

| Path | What |
| --- | --- |
| `/` | Masthead, Need to Know, Featured Video, In the Know |
| `/story/:id` | Brief + language toggle + **sponsored CPCREDO banner under brief** |

## Still placeholder

- **Ads**: dashed AdMob/web slot under the story brief (no SDK yet)
- **Feed automation**: static sample stories; no crawler/API yet
- **Manual push UI**: data flag `isManual` ready; no editor form yet

## License

Private / unpublished unless you choose otherwise on GitHub.

## Public legal pages and temporary TikTok slides

- `/terms` and `/privacy` are static French and English pages in `public/terms.html` and `public/privacy.html`.
- `worker/index.ts` handles `/api/*` and `/tiktok-slides/*`. Other requests keep using the static assets in `dist/`.
- Slides are stored in the `TIKTOK_SLIDES` KV namespace for 24 hours. The first `wrangler deploy` creates the namespace and writes its id to `wrangler.jsonc`; commit that change afterwards.
- Set the upload secret with `env -u CLOUDFLARE_API_TOKEN npx wrangler secret put OPAK_SLIDES_UPLOAD_SECRET`. For local testing, put it in the ignored `.dev.vars` file.

Upload from the Carousel Studio server:

```bash
curl -X POST https://opaknews.com/api/tiktok-slides/upload \
  -H "Authorization: Bearer $OPAK_SLIDES_UPLOAD_SECRET" \
  -F "images=@1.jpg;type=image/jpeg" \
  -F "images=@2.jpg;type=image/jpeg"
```

The order of the `images` fields is preserved, and the returned files are numbered from `1.jpg`. A single JPEG can also be sent as the raw body with `Content-Type: image/jpeg`. Each request accepts 1 to 35 JPEGs, up to 5 MiB per image and 20 MiB for the whole request. For larger carousels, split the upload into several requests.

A successful upload returns HTTP 201:

```json
{
  "token": "<64 hexadecimal characters>",
  "urls": ["https://opaknews.com/tiktok-slides/<token>/1.jpg"],
  "expiresAt": "<ISO 8601 date>"
}
```

TikTok verification files go directly in `public/`, keeping the filename TikTok provides.
