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

/* ---------- build settings ---------- */
const ROOT_DIR = __dirname;
const DIST_DIR = path.join(ROOT_DIR, "dist");
const BLOG_DIR = path.join(DIST_DIR, "blog");
const POSTS_DIR = path.join(ROOT_DIR, "posts");
const API_BASE = "https://api.heycatch.ai/v1";
const SITE_URL = "https://madflowshq.com"; // production canonical origin (apex)
const HEYCATCH_API_KEY = process.env.HEYCATCH_API_KEY || "";

const ARTICLES_PAGE_SIZE = 50;
const MAX_ARTICLES_OFFSET = 5000; // hard safety cap on paging
const MAX_SLUG_LENGTH = 120;
const MAX_META_DESCRIPTION_LENGTH = 160;
const WORDS_PER_MINUTE = 200;
const RIGHT_TO_LEFT_LANGUAGES = new Set(["ar", "he", "fa", "ur"]);

// SECURITY: publish ONLY these files. Anything else in the folder — secrets,
// notes, 2FA codes, verification files — is deliberately NOT deployed.
// Add a new asset here when you intentionally want it on the live site.
const PUBLISHED_FILES = [
  "index.html",
  "about.html",
  "privacy.html",
  "terms.html",
  "book.html",
  "styles.css",
  "app.js",
  "demo.mp4",
  "demo-poster.jpg",
  "robots.txt",
  "og-image.png",
  "logo.png",
  // Twilio domain-verification file — public token, must be served at the root
  "b178916ee84822d7a5ad3a5a72a8d59d.html",
];

/* ---------- HTML sanitizer (one shared instance) ---------- */
const sanitizerWindow = new JSDOM("").window;
const DOMPurify = createDOMPurify(sanitizerWindow);

/* ---------- shared markup (matches the existing site design) ---------- */
const LOGO_SVG = `<svg viewBox="0 0 120 120" width="30" height="30" aria-hidden="true"><rect x="14" y="20" width="92" height="64" rx="20" fill="#fff"/><path d="M36 80 L36 104 L60 82 Z" fill="#fff"/><rect x="30" y="40" width="62" height="9" rx="4.5" fill="#0F766E"/><rect x="30" y="56" width="44" height="9" rx="4.5" fill="#0F766E"/></svg>`;

// Analytics = the PUBLISHABLE pk_ key only (safe in browser). The content key is NOT here.
const ANALYTICS_SCRIPT = `<script type="module">
  import { analytics } from 'https://esm.sh/@heycatch/sdk@0.8.5';
  analytics.init({ projectKey: 'hck_pk_84VkHd1SCjPUVmmF7UL_I6XjiFCsPKoD', requestBatching: false, install: { framework: 'web', agent: 'claude-code' } });
</script>`;

// Organization JSON-LD — present site-wide (shared layout). One spelling: "MadFlows".
const ORGANIZATION_DATA = {
  "@context": "https://schema.org",
  "@type": ["Organization", "ProfessionalService"],
  "@id": SITE_URL + "/#org",
  name: "MadFlows",
  url: SITE_URL + "/",
  logo: SITE_URL + "/logo.png",
  description:
    "Missed-call text-back and workflow automation for contractors and local trades in Madison, WI and the surrounding Dane County area.",
  telephone: "+1-608-250-0750",
  email: "Paulie@MadFlowsHQ.com",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Madison",
    addressRegion: "WI",
    addressCountry: "US",
  },
  areaServed: [
    {
      "@type": "City",
      name: "Madison",
      containedInPlace: { "@type": "State", name: "Wisconsin" },
    },
    { "@type": "AdministrativeArea", name: "Dane County, Wisconsin" },
  ],
  sameAs: [
    "https://www.facebook.com/madflows608",
    "https://www.instagram.com/madflows608",
    "https://x.com/madflows608",
  ],
};

const ORGANIZATION_JSONLD_SCRIPT = renderJsonLdScript(ORGANIZATION_DATA);

/* ---------- small utilities ---------- */
function escapeHtml(value) {
  let text = "";

  if (value != null) {
    text = String(value);
  }

  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toSafeSlug(value) {
  const text = String(value || "");

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH);
}

function formatDisplayDate(isoDate) {
  try {
    const dateOptions = { year: "numeric", month: "long", day: "numeric" };

    return new Date(isoDate).toLocaleDateString("en-US", dateOptions);
  } catch (dateError) {
    return "";
  }
}

// Meta descriptions: clamp to <=160 chars so a long record can't overflow.
function clampMetaDescription(value) {
  let description = "";

  if (value != null) {
    description = String(value);
  }

  description = description.trim();

  if (description.length <= MAX_META_DESCRIPTION_LENGTH) {
    return description;
  }

  const cutToFit = description.slice(0, MAX_META_DESCRIPTION_LENGTH - 3);
  const cutAtWordBoundary = cutToFit.replace(/\s+\S*$/, "").trimEnd();

  return cutAtWordBoundary + "…";
}

// Escapes "<" so the JSON can't close its own <script> tag early.
function renderJsonLdScript(data) {
  const safeJson = JSON.stringify(data).replace(/</g, "\\u003c");

  return `<script type="application/ld+json">${safeJson}</script>`;
}

function getArticleSlug(article) {
  return toSafeSlug(article.slug || article.id);
}

// "December 26, 2026 · 4 min read" (either part may be missing).
function formatPostMetaLine(article) {
  const displayDate = formatDisplayDate(article.published_at || article.published);
  let readTimeText = "";

  if (article.read_time) {
    readTimeText = `${article.read_time} min read`;
  }

  return [displayDate, readTimeText].filter(Boolean).join(" · ");
}

/* ---------- HeyCatch API ---------- */
async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });

  if (!response.ok) {
    const httpError = new Error("HTTP " + response.status);

    httpError.status = response.status;
    throw httpError;
  }

  return response.json();
}

async function fetchArticleList() {
  const encodedKey = encodeURIComponent(HEYCATCH_API_KEY);
  let allArticles = [];
  let offset = 0;
  let totalArticles = Infinity;

  while (allArticles.length < totalArticles) {
    const pageUrl = `${API_BASE}/articles?key=${encodedKey}&limit=${ARTICLES_PAGE_SIZE}&offset=${offset}`;
    const pageData = await fetchJson(pageUrl);
    let pageArticles = [];

    if (Array.isArray(pageData.articles)) {
      pageArticles = pageData.articles;
    }

    if (typeof pageData.total === "number") {
      totalArticles = pageData.total;
    } else {
      totalArticles = pageArticles.length;
    }

    allArticles = allArticles.concat(pageArticles);

    if (pageArticles.length === 0) {
      break;
    }

    offset += ARTICLES_PAGE_SIZE;

    if (offset > MAX_ARTICLES_OFFSET) {
      break;
    }
  }

  return allArticles;
}

async function fetchArticle(idOrSlug) {
  const articleUrl = `${API_BASE}/articles/${encodeURIComponent(idOrSlug)}?key=${encodeURIComponent(HEYCATCH_API_KEY)}`;
  const articleData = await fetchJson(articleUrl);

  return articleData.article;
}

async function fetchHeyCatchArticles() {
  const articles = [];

  if (!HEYCATCH_API_KEY) {
    console.warn("[build] HEYCATCH_API_KEY not set — skipping HeyCatch articles.");
    return articles;
  }

  try {
    const articleStubs = await fetchArticleList();

    for (const stub of articleStubs) {
      const idOrSlug = stub.slug || stub.id;

      try {
        articles.push(await fetchArticle(idOrSlug));
      } catch (articleError) {
        const reason = articleError.status || articleError.message;

        console.warn(`[build] skipped HeyCatch article "${idOrSlug}" (${reason})`);
      }
    }

    console.log(`[build] fetched ${articles.length} article(s) from HeyCatch`);
  } catch (listError) {
    // Per the guide: errors must never break the build — carry on with local posts only.
    const reason = listError.status || listError.message;

    console.warn(`[build] HeyCatch fetch failed (${reason}) — continuing with local posts only.`);
  }

  return articles;
}

/* ---------- local Markdown posts (manual blogging) ----------
   Drop a .md file in posts/ with front matter (title/date/description) and it
   builds into the blog next to the HeyCatch articles. A filename starting with
   "_" is treated as a draft and is NOT published. */
function parseFrontMatter(rawText) {
  const frontMatterMatch = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);

  if (!frontMatterMatch) {
    return { data: {}, body: rawText };
  }

  const frontMatterLines = frontMatterMatch[1].split(/\r?\n/);
  const body = frontMatterMatch[2];
  const data = {};

  for (const line of frontMatterLines) {
    const colonIndex = line.indexOf(":");

    if (colonIndex > 0) {
      const fieldName = line.slice(0, colonIndex).trim();
      const fieldValue = line
        .slice(colonIndex + 1)
        .trim()
        .replace(/^["']|["']$/g, "");

      data[fieldName] = fieldValue;
    }
  }

  return { data, body };
}

function isPublishableMarkdownFile(fileName) {
  const isMarkdown = fileName.toLowerCase().endsWith(".md");
  const isDraft = fileName.startsWith("_");

  return isMarkdown && !isDraft;
}

// Render Markdown → give every h2 an id (for the table of contents) → sanitize.
function renderMarkdownToSafeHtml(markdownBody, markdownParser) {
  const parsedDocument = new JSDOM(markdownParser.parse(markdownBody)).window.document;

  parsedDocument.querySelectorAll("h2:not([id])").forEach(function (heading) {
    let headingId = toSafeSlug(heading.textContent);

    if (!headingId) {
      headingId = "section";
    }

    heading.id = headingId;
  });

  return DOMPurify.sanitize(parsedDocument.body.innerHTML, { ADD_ATTR: ["id"] });
}

function loadLocalPost(fileName, markdownParser) {
  const rawText = fs.readFileSync(path.join(POSTS_DIR, fileName), "utf8");
  const { data, body } = parseFrontMatter(rawText);
  const slug = toSafeSlug(data.slug || fileName.replace(/\.md$/i, ""));
  const wordCount = body.split(/\s+/).filter(Boolean).length;
  const publishedDate = data.date || data.published || new Date().toISOString();
  const updatedDate = data.updated || publishedDate;

  return {
    slug,
    title: data.title || slug,
    meta_description: data.description || data.meta_description || "",
    content_html: renderMarkdownToSafeHtml(body, markdownParser),
    published: publishedDate,
    published_at: publishedDate,
    updated: updatedDate,
    updated_at: updatedDate,
    read_time: Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE)),
    _source: "local",
  };
}

function loadLocalPosts() {
  if (!fs.existsSync(POSTS_DIR)) {
    return [];
  }

  const { marked } = require("marked");
  const postFileNames = fs.readdirSync(POSTS_DIR).filter(isPublishableMarkdownFile);

  return postFileNames.map(function (fileName) {
    return loadLocalPost(fileName, marked);
  });
}

/* ---------- page layout ---------- */
function renderNavBand() {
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

function renderFooter() {
  return `<footer class="site"><div class="wrap"><div class="inner">
    <div><span class="flogo">Mad<span style="color:var(--teal)">Flows</span></span>
      <p class="tag">Workflow automation for local contractors. Operated by A. L. Paul-Emile.</p></div>
    <div class="flinks"><a class="flink" href="/about.html">About</a><a class="flink" href="/#start">Contact</a><a class="flink" href="/privacy.html">Privacy Policy</a><a class="flink" href="/terms.html">Terms</a></div>
    <div class="copy">© 2026 MadFlows LLC DBA MadFlows</div>
  </div></div></footer>`;
}

function renderPageShell({ title, description, canonical, headExtra = "", main, lang = "en" }) {
  let directionAttribute = "";

  if (RIGHT_TO_LEFT_LANGUAGES.has(lang)) {
    directionAttribute = ' dir="rtl"';
  }

  let ogUrlTag = "";
  let canonicalLinkTag = "";

  if (canonical) {
    ogUrlTag = `<meta property="og:url" content="${escapeHtml(canonical)}">`;
    canonicalLinkTag = `<link rel="canonical" href="${escapeHtml(canonical)}">`;
  }

  return `<!doctype html>
<html lang="${escapeHtml(lang || "en")}"${directionAttribute}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="article">
${ogUrlTag}
<meta property="og:image" content="${SITE_URL}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${SITE_URL}/og-image.png">
${canonicalLinkTag}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'%3E%3Crect x='14' y='20' width='92' height='64' rx='20' fill='%230F766E'/%3E%3Cpath d='M36 80 L36 104 L60 82 Z' fill='%230F766E'/%3E%3Crect x='30' y='40' width='62' height='9' rx='4.5' fill='white'/%3E%3Crect x='30' y='56' width='44' height='9' rx='4.5' fill='white'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=Hanken+Grotesk:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/styles.css">
${ANALYTICS_SCRIPT}
${ORGANIZATION_JSONLD_SCRIPT}
${headExtra}
</head>
<body>
${renderNavBand()}
${main}
${renderFooter()}
<button class="to-top" aria-label="Back to top" title="Back to top">↑</button>
<script src="/app.js"></script>
</body>
</html>`;
}

/* ---------- blog index page ---------- */
function renderEmptyBlogIndexMain() {
  return `<section><div class="wrap"><div class="sec-head"><p class="eyebrow">MadFlows blog</p><h1>Notes for contractors</h1><p class="lead">The MadFlows blog is a set of short, practical guides for local contractors on catching more leads and losing fewer jobs. No articles yet — check back soon.</p></div></div></section>`;
}

function renderPostListItem(article) {
  const slug = getArticleSlug(article);
  const metaLine = formatPostMetaLine(article);

  return `<li class="post-item"><a class="post-link" href="/blog/${escapeHtml(slug)}">${escapeHtml(article.title)}</a><span class="post-meta">${escapeHtml(metaLine)}</span></li>`;
}

function renderBlogIndexMain(articles) {
  const postListItems = articles.map(renderPostListItem).join("\n");

  return `<section><div class="wrap"><div class="sec-head reveal"><p class="eyebrow">MadFlows blog</p><h1>Notes for contractors</h1><p class="lead">The MadFlows blog is a set of short, practical guides for local contractors on catching more leads and losing fewer jobs to missed calls and slow follow-up.</p></div>
      <ul class="post-list reveal" data-delay="1">\n${postListItems}\n</ul>
      <div class="sec-head reveal" style="margin-top:44px"><h2>What will you find here?</h2><p class="lead">Plain how-tos on what actually wins work — answering missed calls fast, following up with leads, booking jobs, and automating the back-office busywork — written for people on the tools, not marketers.</p></div></div></section>`;
}

function renderBlogIndex(articles) {
  let mainContent = renderEmptyBlogIndexMain();

  if (articles.length) {
    mainContent = renderBlogIndexMain(articles);
  }

  return renderPageShell({
    title: "Notes for Contractors — MadFlows Blog",
    description: clampMetaDescription(
      "The MadFlows blog — short, practical reads for local contractors on capturing more leads, answering missed calls, and automating back-office busywork.",
    ),
    canonical: `${SITE_URL}/blog/`,
    main: mainContent,
  });
}

/* ---------- blog post page ---------- */
// Table of contents from <h2 id> (excluding the FAQ anchor). Needs two or more headings.
function renderTableOfContents(cleanHtml) {
  try {
    const parsedDocument = new JSDOM(cleanHtml).window.document;
    const sectionHeadings = Array.from(parsedDocument.querySelectorAll("h2[id]")).filter(
      function (heading) {
        return heading.id && heading.id !== "faq";
      },
    );

    if (sectionHeadings.length <= 1) {
      return "";
    }

    const tocLinks = sectionHeadings
      .map(function (heading) {
        return `<li><a href="#${escapeHtml(heading.id)}">${escapeHtml(heading.textContent.trim())}</a></li>`;
      })
      .join("");

    return `<nav class="toc" aria-label="On this page"><p class="toc-title">On this page</p><ul>${tocLinks}</ul></nav>`;
  } catch (tocError) {
    return ""; // TOC is optional
  }
}

// BlogPosting JSON-LD built from the record's own dates (not the build date).
function buildBlogPostingData(article, slug) {
  const blogPosting = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: article.title || "",
    datePublished: article.published_at || article.published || undefined,
    dateModified:
      article.updated_at ||
      article.updated ||
      article.published_at ||
      article.published ||
      undefined,
    description: clampMetaDescription(article.meta_description || ""),
    mainEntityOfPage: `${SITE_URL}/blog/${slug}`,
    author: { "@type": "Organization", name: "MadFlows" },
    publisher: {
      "@type": "Organization",
      name: "MadFlows",
      logo: { "@type": "ImageObject", url: SITE_URL + "/logo.png" },
    },
  };

  for (const fieldName of Object.keys(blogPosting)) {
    if (blogPosting[fieldName] === undefined) {
      delete blogPosting[fieldName];
    }
  }

  return blogPosting;
}

function renderBlogPost(article) {
  const slug = getArticleSlug(article);
  const language = (article.language || "en").toLowerCase();

  // Sanitize body — never insert raw. Keep heading ids for the TOC.
  const cleanHtml = DOMPurify.sanitize(article.content_html || "", { ADD_ATTR: ["id"] });
  const tableOfContents = renderTableOfContents(cleanHtml);
  const metaLine = formatPostMetaLine(article);
  const blogPostingScript = renderJsonLdScript(buildBlogPostingData(article, slug));

  const mainContent = `<article class="article"><div class="wrap doc-page">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › <span>${escapeHtml(article.title)}</span></nav>
    <h1>${escapeHtml(article.title)}</h1>
    <p class="post-meta">${escapeHtml(metaLine)}</p>
    ${tableOfContents}
    <div class="article-body">${cleanHtml}</div>
    <p style="margin-top:34px"><a class="backlink" href="/blog/">← All articles</a></p>
  </div></article>`;

  return renderPageShell({
    title: `${article.title} — MadFlows`,
    description: clampMetaDescription(article.meta_description || ""),
    canonical: `${SITE_URL}/blog/${slug}`,
    headExtra: blogPostingScript,
    main: mainContent,
    lang: language,
  });
}

/* ---------- static files and sitemap ---------- */
function copyPublishedFiles() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  for (const fileName of PUBLISHED_FILES) {
    const sourcePath = path.join(ROOT_DIR, fileName);

    if (fs.existsSync(sourcePath)) {
      fs.cpSync(sourcePath, path.join(DIST_DIR, fileName), { recursive: true });
    } else {
      console.warn(`[build] note: "${fileName}" not found — skipping.`);
    }
  }
}

// "YYYY-MM-DD", or null when the date can't be read.
function toIsoDay(dateValue) {
  try {
    return new Date(dateValue).toISOString().slice(0, 10);
  } catch (dateError) {
    return null;
  }
}

// Last-modified day of a file in the repo, or null if it can't be read.
function getFileModifiedDay(fileName) {
  try {
    return fs.statSync(path.join(ROOT_DIR, fileName)).mtime.toISOString().slice(0, 10);
  } catch (statError) {
    return null;
  }
}

function getSitemapLastModifiedDay(article) {
  return toIsoDay(
    article.updated || article.updated_at || article.published_at || article.published,
  );
}

function renderSitemapUrl(pagePath, lastModifiedDay) {
  let lastModifiedTag = "";

  if (lastModifiedDay) {
    lastModifiedTag = `<lastmod>${lastModifiedDay}</lastmod>`;
  }

  return `  <url><loc>${SITE_URL}${pagePath}</loc>${lastModifiedTag}</url>`;
}

function writeSitemap(articles) {
  // Newest article date drives the blog index's lastmod.
  const newestArticleDay = articles.map(getSitemapLastModifiedDay).filter(Boolean).sort().pop();
  const blogIndexDay = newestArticleDay || getFileModifiedDay("index.html");

  const staticPages = [
    ["/", getFileModifiedDay("index.html")],
    ["/about.html", getFileModifiedDay("about.html")],
    ["/blog/", blogIndexDay],
    ["/privacy.html", getFileModifiedDay("privacy.html")],
    ["/terms.html", getFileModifiedDay("terms.html")],
    ["/book.html", getFileModifiedDay("book.html")],
  ];

  const urlEntries = staticPages.map(function ([pagePath, lastModifiedDay]) {
    return renderSitemapUrl(pagePath, lastModifiedDay);
  });

  for (const article of articles) {
    const pagePath = `/blog/${getArticleSlug(article)}`;

    urlEntries.push(renderSitemapUrl(pagePath, getSitemapLastModifiedDay(article)));
  }

  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries.join("\n")}\n</urlset>\n`;

  fs.writeFileSync(path.join(DIST_DIR, "sitemap.xml"), sitemapXml);
}

/* ---------- merge and write ---------- */
// A local post wins over a HeyCatch one with the same slug; newest first.
function mergePosts(heyCatchArticles, localPosts) {
  const postsBySlug = new Map();

  for (const post of [...heyCatchArticles, ...localPosts]) {
    const slug = getArticleSlug(post);

    if (slug) {
      postsBySlug.set(slug, post);
    }
  }

  return [...postsBySlug.values()].sort(comparePostsNewestFirst);
}

function comparePostsNewestFirst(firstPost, secondPost) {
  const firstDate = String(firstPost.published_at || firstPost.published || "");
  const secondDate = String(secondPost.published_at || secondPost.published || "");

  return secondDate.localeCompare(firstDate);
}

function writeBlogPostPages(posts) {
  for (const post of posts) {
    const slug = getArticleSlug(post);

    if (!slug) {
      continue;
    }

    fs.writeFileSync(path.join(BLOG_DIR, `${slug}.html`), renderBlogPost(post));
  }
}

/* ---------- main ---------- */
async function buildSite() {
  copyPublishedFiles();
  fs.mkdirSync(BLOG_DIR, { recursive: true });

  // 1) HeyCatch articles (AI-generated), if a key is set.
  const heyCatchArticles = await fetchHeyCatchArticles();

  // 2) Local Markdown posts (your manual blogging) from posts/.
  const localPosts = loadLocalPosts();

  if (localPosts.length) {
    console.log(`[build] loaded ${localPosts.length} local post(s) from posts/`);
  }

  // 3) Merge the two sources.
  const posts = mergePosts(heyCatchArticles, localPosts);

  // 4) Render each post page, then the index + sitemap from the merged list.
  writeBlogPostPages(posts);
  fs.writeFileSync(path.join(BLOG_DIR, "index.html"), renderBlogIndex(posts));
  writeSitemap(posts);

  const outputFolder = path.relative(ROOT_DIR, DIST_DIR);
  const postCounts = `${heyCatchArticles.length} HeyCatch + ${localPosts.length} local`;

  console.log(`[build] done → ${outputFolder}/ (blog: ${posts.length} post(s) — ${postCounts})`);
}

// Last-resort guard: still emit a usable site so the deploy doesn't fail.
function handleUnexpectedBuildError(error) {
  console.error("[build] unexpected error:", error);

  try {
    fs.mkdirSync(BLOG_DIR, { recursive: true });
    fs.writeFileSync(path.join(BLOG_DIR, "index.html"), renderBlogIndex([]));
  } catch (fallbackError) {
    // Nothing more can be done here; exit cleanly below anyway.
  }

  process.exit(0);
}

buildSite().catch(handleUnexpectedBuildError);
