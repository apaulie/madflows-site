# MadFlows website

Marketing site for **MadFlows**, a missed-call text-back service for contractors and local trades
in the Madison, WI area. When a contractor misses a call on a job, the service texts the caller
back so the lead doesn't go to the next company. This repo is the public website and blog, not the
text-back system itself.

| Light theme | Dark theme |
| --- | --- |
| ![Landing page, light theme](docs/screenshots/home-light.png) | ![Landing page, dark theme](docs/screenshots/home-dark.png) |

## What it does

- **Landing page** that explains the service, with a demo video.
- **Booking page** with an embedded Calendly calendar, a call button and an SMS-consent notice.
- **About, Privacy and SMS Terms pages**, written for SMS messaging compliance.
- **Blog built at deploy time** from two sources: articles pulled from the HeyCatch API, and
  Markdown files in `posts/` (a file starting with `_` is a draft and is skipped).
- **Light and dark theme** toggle that remembers the visitor's choice.
- **SEO basics:** generated `sitemap.xml`, canonical URLs, Open Graph tags, schema.org data,
  and short links (`/a` to `/z`, `/0` to `/9`) that tag traffic by campaign.

## Tech stack

- Plain HTML, CSS and vanilla JavaScript (no front-end framework).
- Node.js 20 build script (`build.js`) using `marked`, `jsdom` and `DOMPurify` to turn
  Markdown and API content into safe, static blog pages.
- Hosted on Netlify (`netlify.toml`): build command, redirects and security headers.

## Security choices

- The HeyCatch API key is read from an environment variable at build time only and is never
  written into a page.
- The build publishes only an explicit list of files (`PUBLISHED_FILES` in `build.js`), so notes or
  stray files in the repo never reach the live site.
- Blog HTML is sanitized with DOMPurify before it's written.
- Security headers on every response (HSTS, nosniff, frame denial, referrer policy), with a
  Content-Security-Policy running in report-only mode until it's tightened.
- `.gitignore` keeps `.env` files and recovery-code files out of the repo.

## Run it locally

Requires Node.js 20 or later.

```bash
npm install
HEYCATCH_API_KEY=your_key node build.js   # the key is optional; without it, only posts/ are built
```

Before calling a change done, format and check it (the code style rules are in `CLAUDE.md`):

```bash
npm run format         # Prettier
npm run format:check   # what CI-style checks would run
node --check app.js && node --check build.js
```

The finished site is in `dist/`. Serve that folder with any static file server to preview it.

To add a blog post, copy `posts/_TEMPLATE.md` to a new file name without the leading `_`,
fill in the front matter (title, date, description) and rebuild.

## Status

The business's website, configured to build and deploy on Netlify. Last updated December 2026.

## Next

- Switch the Content-Security-Policy from report-only to enforced once reports are clean
  (remove `'unsafe-inline'` by moving inline scripts and styles to hashes or nonces).
