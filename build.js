/* ===========================================================================
   MadFlows site build — assembles dist/ and generates the blog at build time.

   The HeyCatch key is read from process.env.HEYCATCH_API_KEY (a Netlify
   environment variable). It is used ONLY here, server-side, at build time —
   it is never written into any generated page, so it never reaches the browser.

   Usage:
     HEYCATCH_API_KEY=hck_lv_xxx node build.js      (local preview)
     Netlify runs: npm run build  (key comes from the env-var field)
   =========================================================================== */
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");
const createDOMPurify = require("dompurify");

const ROOT = __dirname;
const DIST = path.join(ROOT, "dist");
const BLOG_DIR = path.join(DIST, "blog");
const API_BASE = "https://api.heycatch.ai/v1";
const SITE_URL = "https://madflowshq.com"; // production canonical origin (apex)
const KEY = process.env.HEYCATCH_API_KEY || "";

const { window } = new JSDOM("");
const DOMPurify = createDOMPurify(window);

/* ---------- small utilities ---------- */
const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const safeSlug = (s) => String(s || "").toLowerCase()
  .replace(/[^a-z0-9\-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);

const fmtDate = (iso) => {
  try { return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); }
  catch (e) { return ""; }
};

// Meta descriptions: clamp to <=160 chars so a long record can't overflow.
const clampDesc = (s) => { s = String(s == null ? "" : s).trim(); return s.length > 160 ? s.slice(0, 157).replace(/\s+\S*$/, "").trimEnd() + "…" : s; };

const RTL = new Set(["ar", "he", "fa", "ur"]);

/* ---------- HeyCatch API ---------- */
async function apiGet(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) { const e = new Error("HTTP " + res.status); e.status = res.status; throw e; }
  return res.json();
}

async function listAllArticles() {
  const limit = 50;
  let offset = 0, total = Infinity, all = [];
  while (all.length < total) {
    const data = await apiGet(`${API_BASE}/articles?key=${encodeURIComponent(KEY)}&limit=${limit}&offset=${offset}`);
    const items = Array.isArray(data.articles) ? data.articles : [];
    total = typeof data.total === "number" ? data.total : items.length;
    all = all.concat(items);
    if (items.length === 0) break;
    offset += limit;
    if (offset > 5000) break; // hard safety cap
  }
  return all;
}

async function getArticle(idOrSlug) {
  const data = await apiGet(`${API_BASE}/articles/${encodeURIComponent(idOrSlug)}?key=${encodeURIComponent(KEY)}`);
  return data.article;
}

/* ---------- local Markdown posts (manual blogging) ----------
   Drop a .md file in posts/ with front matter (title/date/description) and it
   builds into the blog next to the HeyCatch articles. A filename starting with
   "_" is treated as a draft and is NOT published. */
function parseFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  const data = {};
  m[1].split(/\r?\n/).forEach((line) => {
    const i = line.indexOf(":");
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  });
  return { data, body: m[2] };
}

function loadLocalPosts() {
  const dir = path.join(ROOT, "posts");
  if (!fs.existsSync(dir)) return [];
  const { marked } = require("marked");
  return fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".md") && !f.startsWith("_"))
    .map((f) => {
      const { data, body } = parseFrontMatter(fs.readFileSync(path.join(dir, f), "utf8"));
      const slug = safeSlug(data.slug || f.replace(/\.md$/i, ""));
      // render markdown → give every h2 an id (for the table of contents) → sanitize
      const doc = new JSDOM(marked.parse(body)).window.document;
      doc.querySelectorAll("h2:not([id])").forEach((h) => { h.id = safeSlug(h.textContent) || "section"; });
      const content_html = DOMPurify.sanitize(doc.body.innerHTML, { ADD_ATTR: ["id"] });
      const words = body.split(/\s+/).filter(Boolean).length;
      const date = data.date || data.published || new Date().toISOString();
      return {
        slug,
        title: data.title || slug,
        meta_description: data.description || data.meta_description || "",
        content_html,
        published: date, published_at: date,
        updated: data.updated || date, updated_at: data.updated || date,
        read_time: Math.max(1, Math.round(words / 200)),
        _source: "local"
      };
    });
}

/* ---------- shared markup (matches the existing site design) ---------- */
const LOGO_SVG = `<svg viewBox="0 0 120 120" width="30" height="30" aria-hidden="true"><rect x="14" y="20" width="92" height="64" rx="20" fill="#fff"/><path d="M36 80 L36 104 L60 82 Z" fill="#fff"/><rect x="30" y="40" width="62" height="9" rx="4.5" fill="#0F766E"/><rect x="30" y="56" width="44" height="9" rx="4.5" fill="#0F766E"/></svg>`;

function navBand() {
  return `<div class="band-teal">
  <nav class="nav"><div class="wrap">
    <a class="logo" href="/" aria-label="MadFlows home">${LOGO_SVG} MadFlows</a>
    <div class="nav-links" id="navLinks">
      <a href="/#demo">Demo</a>
      <a href="/#how">How it works</a>
      <a href="/#automate">What else</a>
      <a href="/blog/">Blog</a>
      <a href="/#start">Contact</a>
    </div>
    <div class="nav-actions">
      <button class="icon-btn" data-theme-toggle aria-label="Toggle dark mode" title="Toggle dark mode"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg></button>
      <a class="btn btn-white" href="https://calendly.com/madflows608/madflowsintro" target="_blank" rel="noopener">Start free</a>
      <button class="icon-btn hamburger" aria-label="Open menu" aria-expanded="false" aria-controls="navLinks"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    </div>
  </div></nav>
</div>`;
}

function footer() {
  return `<footer class="site"><div class="wrap"><div class="inner">
    <div><span class="flogo">Mad<span style="color:var(--teal)">Flows</span></span>
      <p class="tag">Workflow automation for local contractors. Operated by A. L. Paul-Emile.</p></div>
    <div class="flinks"><a class="flink" href="/about.html">About</a><a class="flink" href="/#start">Contact</a><a class="flink" href="/privacy.html">Privacy Policy</a><a class="flink" href="/terms.html">Terms</a></div>
    <div class="copy">© 2026 MadFlows LLC DBA MadFlows</div>
  </div></div></footer>`;
}

// Analytics = the PUBLISHABLE pk_ key only (safe in browser). The content key is NOT here.
const ANALYTICS = `<script type="module">
  import { analytics } from 'https://esm.sh/@heycatch/sdk@0.8.5';
  analytics.init({ projectKey: 'hck_pk_84VkHd1SCjPUVmmF7UL_I6XjiFCsPKoD', requestBatching: false, install: { framework: 'web', agent: 'claude-code' } });
</script>`;

// Organization JSON-LD — present site-wide (shared layout). One spelling: "MadFlows".
const ORG_JSONLD = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org", "@type": ["Organization", "ProfessionalService"], "@id": SITE_URL + "/#org",
  name: "MadFlows", url: SITE_URL + "/", logo: SITE_URL + "/logo.png",
  description: "Missed-call text-back and workflow automation for contractors and local trades in Madison, WI and the surrounding Dane County area.",
  telephone: "+1-608-250-0750", email: "Paulie@MadFlowsHQ.com",
  address: { "@type": "PostalAddress", addressLocality: "Madison", addressRegion: "WI", addressCountry: "US" },
  areaServed: [{ "@type": "City", name: "Madison", containedInPlace: { "@type": "State", name: "Wisconsin" } }, { "@type": "AdministrativeArea", name: "Dane County, Wisconsin" }],
  sameAs: ["https://www.facebook.com/madflows608", "https://www.instagram.com/madflows608", "https://x.com/madflows608"]
}).replace(/</g, "\\u003c")}</script>`;

function shell({ title, description, canonical, headExtra = "", main, lang = "en" }) {
  const dir = RTL.has(lang) ? ' dir="rtl"' : "";
  return `<!doctype html>
<html lang="${esc(lang || "en")}"${dir}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="article">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ""}
<meta property="og:image" content="${SITE_URL}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE_URL}/og-image.png">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'%3E%3Crect x='14' y='20' width='92' height='64' rx='20' fill='%230F766E'/%3E%3Cpath d='M36 80 L36 104 L60 82 Z' fill='%230F766E'/%3E%3Crect x='30' y='40' width='62' height='9' rx='4.5' fill='white'/%3E%3Crect x='30' y='56' width='44' height='9' rx='4.5' fill='white'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=Hanken+Grotesk:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/styles.css">
${ANALYTICS}
${ORG_JSONLD}
${headExtra}
</head>
<body>
${navBand()}
${main}
${footer()}
<button class="to-top" aria-label="Back to top" title="Back to top">↑</button>
<script src="/app.js"></script>
</body>
</html>`;
}

/* ---------- renderers ---------- */
function renderIndex(list) {
  let main;
  if (!list.length) {
    main = `<section><div class="wrap"><div class="sec-head"><p class="eyebrow">MadFlows blog</p><h1>Notes for contractors</h1><p class="lead">The MadFlows blog is a set of short, practical guides for local contractors on catching more leads and losing fewer jobs. No articles yet — check back soon.</p></div></div></section>`;
  } else {
    const items = list.map((a) => {
      const slug = safeSlug(a.slug || a.id);
      const date = fmtDate(a.published_at || a.published);
      const rt = a.read_time ? `${a.read_time} min read` : "";
      const meta = [date, rt].filter(Boolean).join(" · ");
      return `<li class="post-item"><a class="post-link" href="/blog/${esc(slug)}">${esc(a.title)}</a><span class="post-meta">${esc(meta)}</span></li>`;
    }).join("\n");
    main = `<section><div class="wrap"><div class="sec-head reveal"><p class="eyebrow">MadFlows blog</p><h1>Notes for contractors</h1><p class="lead">The MadFlows blog is a set of short, practical guides for local contractors on catching more leads and losing fewer jobs to missed calls and slow follow-up.</p></div>
      <ul class="post-list reveal" data-delay="1">\n${items}\n</ul>
      <div class="sec-head reveal" style="margin-top:44px"><h2>What will you find here?</h2><p class="lead">Plain how-tos on what actually wins work — answering missed calls fast, following up with leads, booking jobs, and automating the back-office busywork — written for people on the tools, not marketers.</p></div></div></section>`;
  }
  return shell({
    title: "Notes for Contractors — MadFlows Blog",
    description: clampDesc("The MadFlows blog — short, practical reads for local contractors on capturing more leads, answering missed calls, and automating back-office busywork."),
    canonical: `${SITE_URL}/blog/`,
    main
  });
}

function renderPost(a) {
  const slug = safeSlug(a.slug || a.id);
  const lang = (a.language || "en").toLowerCase();

  // Sanitize body — never insert raw. Keep heading ids for the TOC.
  const cleanHtml = DOMPurify.sanitize(a.content_html || "", { ADD_ATTR: ["id"] });

  // Table of contents from <h2 id> (excluding the FAQ anchor)
  let toc = "";
  try {
    const doc = new JSDOM(cleanHtml).window.document;
    const heads = Array.from(doc.querySelectorAll("h2[id]")).filter((h) => h.id && h.id !== "faq");
    if (heads.length > 1) {
      toc = `<nav class="toc" aria-label="On this page"><p class="toc-title">On this page</p><ul>` +
        heads.map((h) => `<li><a href="#${esc(h.id)}">${esc(h.textContent.trim())}</a></li>`).join("") +
        `</ul></nav>`;
    }
  } catch (e) { /* TOC is optional */ }

  const date = fmtDate(a.published_at || a.published);
  const rt = a.read_time ? `${a.read_time} min read` : "";
  const metaLine = [date, rt].filter(Boolean).join(" · ");

  // BlogPosting JSON-LD built from the record's own dates (not the build date).
  const blogPosting = {
    "@context": "https://schema.org", "@type": "BlogPosting",
    headline: a.title || "",
    datePublished: a.published_at || a.published || undefined,
    dateModified: a.updated_at || a.updated || a.published_at || a.published || undefined,
    description: clampDesc(a.meta_description || ""),
    mainEntityOfPage: `${SITE_URL}/blog/${slug}`,
    author: { "@type": "Organization", name: "MadFlows" },
    publisher: { "@type": "Organization", name: "MadFlows", logo: { "@type": "ImageObject", url: SITE_URL + "/logo.png" } }
  };
  Object.keys(blogPosting).forEach((k) => blogPosting[k] === undefined && delete blogPosting[k]);
  const headExtra = `<script type="application/ld+json">${JSON.stringify(blogPosting).replace(/</g, "\\u003c")}</script>`;

  const main = `<article class="article"><div class="wrap doc-page">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › <span>${esc(a.title)}</span></nav>
    <h1>${esc(a.title)}</h1>
    <p class="post-meta">${esc(metaLine)}</p>
    ${toc}
    <div class="article-body">${cleanHtml}</div>
    <p style="margin-top:34px"><a class="backlink" href="/blog/">← All articles</a></p>
  </div></article>`;

  return shell({
    title: `${a.title} — MadFlows`,
    description: clampDesc(a.meta_description || ""),
    canonical: `${SITE_URL}/blog/${slug}`,
    headExtra,
    main,
    lang
  });
}

/* ---------- file helpers ---------- */
// SECURITY: publish ONLY these files. Anything else in the folder — secrets,
// notes, 2FA codes, verification files — is deliberately NOT deployed.
// Add a new asset here when you intentionally want it on the live site.
const PUBLISH = ["index.html", "about.html", "privacy.html", "terms.html", "book.html", "styles.css", "app.js", "demo.mp4", "demo-poster.jpg",
  "robots.txt", "og-image.png", "logo.png",
  // Twilio domain-verification file — public token, must be served at the root
  "b178916ee84822d7a5ad3a5a72a8d59d.html"];

function copyStatic() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  for (const name of PUBLISH) {
    const src = path.join(ROOT, name);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(DIST, name), { recursive: true });
    else console.warn(`[build] note: "${name}" not found — skipping.`);
  }
}

function writeSitemap(list) {
  const iso = (d) => { try { return new Date(d).toISOString().slice(0, 10); } catch (e) { return null; } };
  const mtime = (f) => { try { return fs.statSync(path.join(ROOT, f)).mtime.toISOString().slice(0, 10); } catch (e) { return null; } };
  // Newest article date drives the blog index's lastmod.
  const newest = list.map((a) => iso(a.updated || a.updated_at || a.published_at || a.published)).filter(Boolean).sort().pop();
  const staticPages = [
    ["/", mtime("index.html")],
    ["/about.html", mtime("about.html")],
    ["/blog/", newest || mtime("index.html")],
    ["/privacy.html", mtime("privacy.html")],
    ["/terms.html", mtime("terms.html")],
    ["/book.html", mtime("book.html")]
  ];
  const urls = staticPages.map(([loc, lm]) => `  <url><loc>${SITE_URL}${loc}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ""}</url>`);
  list.forEach((a) => {
    const slug = safeSlug(a.slug || a.id);
    const lm = iso(a.updated || a.updated_at || a.published_at || a.published);
    urls.push(`  <url><loc>${SITE_URL}/blog/${slug}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ""}</url>`);
  });
  fs.writeFileSync(path.join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`);
}

/* ---------- main ---------- */
(async function main() {
  copyStatic();
  fs.mkdirSync(BLOG_DIR, { recursive: true });

  // 1) HeyCatch articles (AI-generated), if a key is set.
  const heycatch = [];
  if (!KEY) {
    console.warn("[build] HEYCATCH_API_KEY not set — skipping HeyCatch articles.");
  } else {
    try {
      const stubs = await listAllArticles();
      for (const stub of stubs) {
        try { heycatch.push(await getArticle(stub.slug || stub.id)); }
        catch (e) { console.warn(`[build] skipped HeyCatch article "${stub.slug || stub.id}" (${e.status || e.message})`); }
      }
      console.log(`[build] fetched ${heycatch.length} article(s) from HeyCatch`);
    } catch (e) {
      // Per the guide: errors must never break the build — carry on with local posts only.
      console.warn(`[build] HeyCatch fetch failed (${e.status || e.message}) — continuing with local posts only.`);
    }
  }

  // 2) Local Markdown posts (your manual blogging) from posts/.
  const local = loadLocalPosts();
  if (local.length) console.log(`[build] loaded ${local.length} local post(s) from posts/`);

  // 3) Merge: a local post wins over a HeyCatch one with the same slug; newest first.
  const bySlug = new Map();
  [...heycatch, ...local].forEach((p) => { const k = safeSlug(p.slug || p.id); if (k) bySlug.set(k, p); });
  const posts = [...bySlug.values()].sort((a, b) =>
    String(b.published_at || b.published || "").localeCompare(String(a.published_at || a.published || "")));

  // 4) Render each post page, then the index + sitemap from the merged list.
  for (const a of posts) {
    const slug = safeSlug(a.slug || a.id);
    if (!slug) continue;
    fs.writeFileSync(path.join(BLOG_DIR, `${slug}.html`), renderPost(a));
  }
  fs.writeFileSync(path.join(BLOG_DIR, "index.html"), renderIndex(posts));
  writeSitemap(posts);
  console.log(`[build] done → ${path.relative(ROOT, DIST)}/ (blog: ${posts.length} post(s) — ${heycatch.length} HeyCatch + ${local.length} local)`);
})().catch((e) => {
  // Last-resort guard: still emit a usable site so the deploy doesn't fail.
  console.error("[build] unexpected error:", e);
  try { fs.mkdirSync(BLOG_DIR, { recursive: true }); fs.writeFileSync(path.join(BLOG_DIR, "index.html"), renderIndex([])); } catch (_) {}
  process.exit(0);
});
