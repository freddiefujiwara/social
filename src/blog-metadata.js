// --- Article titles from the blog RSS feed ---

function unescapeXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Parse the blog RSS into a Map of article id -> title. The feed's
// item links are https://freddiefujiwara.com/blog/<id>. Tolerant by
// design: anything unparsable is skipped, never thrown.
export function parseRssTitles(xml) {
  const titles = new Map();
  if (typeof xml !== "string") {
    return titles;
  }
  const itemPattern = /<item>([\s\S]*?)<\/item>/g;
  let item;
  while ((item = itemPattern.exec(xml)) !== null) {
    const title = /<title>([\s\S]*?)<\/title>/.exec(item[1]);
    const link = /<link>([\s\S]*?)<\/link>/.exec(item[1]);
    if (!title || !link) {
      continue;
    }
    const id = unescapeXml(link[1].trim()).split("/").filter(Boolean).pop();
    if (id) {
      titles.set(id, unescapeXml(title[1].trim()));
    }
  }
  return titles;
}

export async function fetchArticleTitles(rssUrl, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(rssUrl);
    return parseRssTitles(await res.text());
  } catch {
    return new Map();
  }
}

// --- Blog article tags (blog-gas titles payload) ---
//
// The blog API's lightweight titles payload ({ ids, titles, tags })
// carries the article id -> tag list map next to the titles: the
// same public metadata the blog itself renders its tag pages from.
// It is the only source of the path -> genre mapping for the blog
// tab; when it cannot be fetched, the genre section stays hidden
// instead of guessing genres from titles.

export function parseBlogMeta(data) {
  const tags = new Map();
  const titles = new Map();
  if (!data || typeof data !== "object") {
    return { tags, titles };
  }
  if (data.titles && typeof data.titles === "object") {
    for (const [id, title] of Object.entries(data.titles)) {
      if (typeof title === "string" && title) {
        titles.set(id, title);
      }
    }
  }
  if (data.tags && typeof data.tags === "object") {
    for (const [id, list] of Object.entries(data.tags)) {
      if (!Array.isArray(list)) {
        continue;
      }
      const clean = [
        ...new Set(
          list
            .filter((tag) => typeof tag === "string")
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ];
      if (clean.length) {
        tags.set(id, clean);
      }
    }
  }
  return { tags, titles };
}

// Fetch the titles payload for its tag map. The blog-gas tag cache
// can answer with every tag list empty while it is cold (the blog
// front-end merges around the same quirk), so one retry is made
// whenever the first attempt yields no tags at all. Any failure
// resolves to empty maps, never a rejection.
export async function fetchBlogMeta(url, fetchImpl = fetch) {
  let meta = { tags: new Map(), titles: new Map() };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchImpl(url);
      meta = parseBlogMeta(await res.json());
    } catch {
      meta = { tags: new Map(), titles: new Map() };
    }
    if (meta.tags.size > 0) {
      break;
    }
  }
  return meta;
}

// --- Blog translation status (blog-gas ?o=translation-status) ---
//
// blog-gas judges every article's English and Chinese snapshots
// against the current Japanese article: "fresh" (the translation
// matches the Japanese article's modified time), "stale" (a
// translation exists but the Japanese article has moved on) or
// "missing" (no translation yet). The payload is
// { generatedAt, total, languages: { en: { fresh, stale,
// missing }, zh: { ... } }, articles: [{ id, title, en, zh }] }
// with the articles newest first. It is the only honest source
// for the blog tab's 翻訳ステータス section: counting translated
// titles instead would call an article translated while its
// article page still serves Japanese, the split this status
// exists to expose.

export const TRANSLATION_LANGS = [
  { key: "en", label: "英語" },
  { key: "zh", label: "中国語" },
];

const TRANSLATION_STATUSES = ["fresh", "stale", "missing"];

// A status the payload did not name (or named in a shape this
// client predates) is certainly not fresh, so it reads as
// "missing": the article lands on the attention list instead of
// silently passing as translated.
function translationStatusOf(value) {
  return TRANSLATION_STATUSES.includes(value) ? value : "missing";
}

function translationCountOf(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

// Shape the payload into the section's model, or null when the
// response is not a translation status at all (another payload
// shape, an error page's JSON, junk): the section then ends on
// its failure line rather than rendering invented numbers. The
// per-language counts come from the payload's own summary; a
// summary that is absent or incomplete is derived from the
// article rows instead, so the two halves can never disagree
// on screen. Article rows without a usable id are dropped, and
// a row without a title falls back to its id, the same fallback
// the per-article table uses.
export function parseTranslationStatus(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  if (
    !Array.isArray(data.articles) &&
    !(data.languages && typeof data.languages === "object")
  ) {
    return null;
  }
  const articles = (Array.isArray(data.articles) ? data.articles : [])
    .filter(
      (article) =>
        article && typeof article.id === "string" && article.id.length > 0,
    )
    .map((article) => ({
      id: article.id,
      title:
        typeof article.title === "string" && article.title
          ? article.title
          : article.id,
      en: translationStatusOf(article.en),
      zh: translationStatusOf(article.zh),
    }));
  const languages = {};
  for (const { key } of TRANSLATION_LANGS) {
    const summary =
      data.languages && typeof data.languages === "object"
        ? data.languages[key]
        : null;
    if (
      summary &&
      typeof summary === "object" &&
      TRANSLATION_STATUSES.every((status) => Number.isFinite(summary[status]))
    ) {
      languages[key] = {
        fresh: translationCountOf(summary.fresh),
        stale: translationCountOf(summary.stale),
        missing: translationCountOf(summary.missing),
      };
    } else {
      languages[key] = { fresh: 0, stale: 0, missing: 0 };
      for (const article of articles) {
        languages[key][article[key]] += 1;
      }
    }
  }
  return {
    generatedAt:
      typeof data.generatedAt === "string" && data.generatedAt
        ? data.generatedAt
        : null,
    total:
      Number.isFinite(data.total) && data.total >= 0
        ? Math.floor(data.total)
        : articles.length,
    languages,
    articles,
  };
}

// The articles that need attention: anything not fresh in at
// least one language, in the payload's (newest-first) order,
// each with its problems as [{ lang, label, status }] in
// English-then-Chinese order.
export function translationAttention(status) {
  if (!status || !Array.isArray(status.articles)) {
    return [];
  }
  return status.articles
    .filter((article) => article.en !== "fresh" || article.zh !== "fresh")
    .map((article) => ({
      ...article,
      problems: TRANSLATION_LANGS.filter(
        ({ key }) => article[key] !== "fresh",
      ).map(({ key, label }) => ({
        lang: key,
        label,
        status: article[key],
      })),
    }));
}

// Fetch the translation status. Any failure — network, a
// non-JSON answer, a payload of another shape — resolves to
// null, never a rejection, so the caller can settle the section
// on its failure line.
export async function fetchTranslationStatus(url, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url);
    return parseTranslationStatus(await res.json());
  } catch {
    return null;
  }
}

// One title map out of the two blog title sources: the titles
// payload (?o=titles) fills the map first and the RSS titles win
// on overlap — the merge the blog tab's sections all share, so a
// failure of either single fetch no longer blanks every title.
export function mergeBlogTitles(metaTitles, rssTitles) {
  const titles = new Map(metaTitles || []);
  for (const [id, title] of rssTitles || []) {
    titles.set(id, title);
  }
  return titles;
}

// The publication day of one article, as the "YYYYMMDD" day key
// the chart builders take, read off the leading "YYYY-MM-DD" of
// its title. The merged title map the blog tab renders from
// carries no date field of its own — the titles payload is
// { ids, titles, tags } and parseRssTitles keeps only the text —
// but every article title opens with its publication date (the
// RSS items carry a pubDate too, and it agrees with the prefix),
// so the prefix is the date source for the daily chart's article
// overlay. A title without a well-formed leading date yields
// null and the article simply takes no part in the overlay.
export function blogArticleDateKey(title) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:\s|$)/.exec(String(title || ""));
  if (!match) {
    return null;
  }
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${match[1]}${match[2]}${match[3]}`;
}

// The blog's articles grouped by publication day, for the daily
// chart's overlay: [{ date, articles: [{ id, title, href }] }]
// with days ascending and each day's articles in title order.
// Only articles whose title carries a date (blogArticleDateKey)
// take part. The href is the canonical article URL, the same
// target pageDisplay builds for an article path.
export function blogArticlesByDate(titles, origin) {
  const byDate = new Map();
  for (const [id, title] of titles || []) {
    const date = blogArticleDateKey(title);
    if (!date) {
      continue;
    }
    if (!byDate.has(date)) {
      byDate.set(date, []);
    }
    byDate.get(date).push({ id, title, href: `${origin}/blog/${id}` });
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([date, articles]) => ({
      date,
      articles: articles.sort((a, b) =>
        a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
      ),
    }));
}
