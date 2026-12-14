import { dimensionValueOf, rowsOf } from "./report-data.js";
import { blogArticleDateKey } from "./blog-metadata.js";

// --- Page path display (title + link) ---

// Friendly labels for the site's own app pages. Blog article paths
// are resolved through the RSS titles instead.
const KNOWN_PAGES = {
  "/": "トップページ",
  "/blog/": "ブログ トップ",
  "/list-of-stuff/": "持ち物リスト",
  "/health/": "健康",
  "/asset/": "資産",
  "/alarm/": "アラーム",
  "/tweet/": "ツイート",
  "/ga/": "アクセス解析",
  "/social/": "アクセス解析",
};

// A pagePath with its routing prefixes removed: the leading
// slash, the /blog/ segment when present, a language segment
// (en or zh) when it sits immediately after /blog/, and one
// trailing slash. What remains is the candidate article id —
// or, for non-article paths, a remainder that still contains
// a slash or fails the article token test below. The language
// segment counts only right after /blog/, mirroring
// social-gas's articleIdFromPath_ so the gas and the front end
// key an article the same way: /blog/en/<id> belongs to the
// article <id>, while a bare /en/<id> is not an article path.
function pagePathRest(path) {
  const raw = String(path || "");
  const rest = raw.replace(/^\/(blog\/)?/, "").replace(/\/$/, "");
  return raw.startsWith("/blog/") ? rest.replace(/^(en|zh)\//, "") : rest;
}

// The identity a pagePath counts under in the ranking. Blog articles
// were recorded both as /<id> (the SPA's base-relative route) and as
// /blog/<id> (the real URL); both canonicalize to /blog/<id> so their
// views merge into one row. The blog's translations add
// /blog/en/<id> and /blog/zh/<id>, which canonicalize the same way.
// Every other path is its own identity.
export function canonicalPageKey(path) {
  const id = pagePathRest(path);
  // Article ids are the long URL-safe document tokens (they start
  // with a digit); app pages such as /list-of-stuff/ are not articles
  // and keep their own identity.
  if (/^[0-9][A-Za-z0-9_-]{24,}$/.test(id)) {
    return `/blog/${id}`;
  }
  return path;
}

// Shape one GA pagePath into a display label and a link target.
// Article paths appear both as /<id> and /blog/<id> — and as
// /blog/en/<id> / /blog/zh/<id> for the translations; all resolve
// to the canonical /blog/<id> URL. Unknown paths keep the raw
// path as the label and still link to the page itself.
export function pageDisplay(path, titles, origin) {
  const href = (p) => `${origin}${p}`;
  if (KNOWN_PAGES[path]) {
    return { label: KNOWN_PAGES[path], href: href(path) };
  }
  const id = pagePathRest(path);
  if (id && !id.includes("/") && titles && titles.has(id)) {
    return { label: titles.get(id), href: href(`/blog/${id}`) };
  }
  return { label: path, href: href(path) };
}

// Build the page ranking with split article paths merged: rows that
// share a canonical key are summed first, then sorted by views.
// Returns [{ label, href, views }] ready to render.
export function pageRanking(response, titles, origin, limit = 10) {
  const merged = new Map();
  for (const row of rowsOf(response)) {
    const path = dimensionValueOf(row);
    if (path === null) {
      continue;
    }
    const views = Number(row.metricValues?.[0]?.value) || 0;
    const key = canonicalPageKey(path);
    merged.set(key, (merged.get(key) || 0) + views);
  }
  return [...merged.entries()]
    .map(([key, views]) => ({ ...pageDisplay(key, titles, origin), views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, limit);
}

// --- Blog views by language (blog tab) ---
// The site serves its pages in three languages, told apart by
// the URL alone: English lives under /en/ (the top page's
// language root) and /blog/en/ (the blog's), Chinese under
// /zh/ and /blog/zh/ analogously, and everything else — the
// Japanese blog and top page, plus the Japanese-only app paths
// such as /list-of-stuff/ — counts as Japanese. The split is a
// pure prefix rule over the raw page rows (no canonical
// merging: an article's /<id> row is Japanese either way), so
// the three buckets always sum to the pages report's own
// total. Only views exist per path — the report carries no
// per-path users — so the split is views-only.

export function blogLanguageOfPath(path) {
  if (
    path === "/en" ||
    path.startsWith("/en/") ||
    path.startsWith("/blog/en/")
  ) {
    return "en";
  }
  if (
    path === "/zh" ||
    path.startsWith("/zh/") ||
    path.startsWith("/blog/zh/")
  ) {
    return "zh";
  }
  return "ja";
}

const BLOG_LANGUAGE_LABELS = [
  { key: "ja", label: "日本語" },
  { key: "en", label: "英語" },
  { key: "zh", label: "中国語" },
];

// The three language buckets over a pages report, in display
// order, each with its share of the report's total views (one
// decimal; 0 when the report is empty).
export function blogLanguageViews(response) {
  const sums = { ja: 0, en: 0, zh: 0 };
  let total = 0;
  for (const row of rowsOf(response)) {
    const path = dimensionValueOf(row);
    if (path === null) {
      continue;
    }
    const views = Number(row.metricValues?.[0]?.value) || 0;
    sums[blogLanguageOfPath(path)] += views;
    total += views;
  }
  return BLOG_LANGUAGE_LABELS.map(({ key, label }) => ({
    key,
    label,
    views: sums[key],
    share: total > 0 ? Math.round((sums[key] / total) * 1000) / 10 : 0,
  }));
}

const ARTICLE_KEY_PATTERN = /^\/blog\/([0-9][A-Za-z0-9_-]{24,})$/;

// Each article-only report uses the same key, independent of
// the language/SPA path under which GA recorded a row.
const reportArticleId = (row) =>
  ARTICLE_KEY_PATTERN.exec(canonicalPageKey(row.dimensionValues?.[0]?.value))?.[1];

// Per-article display times from the speed report (pagePath x
// [render_ms total, sample count, slow count], served by
// social-gas from its blog_speed tab), as a Map of article id
// -> { avgMs, samples, slow }: split article paths merge under
// the canonical key with totals, samples and slow counts
// summed, and nothing is cut to a top-N, so the per-article
// table can join every article the report covers. The average
// is total / samples in whole milliseconds. Articles with no
// recorded display are absent from the report and stay absent
// here. The report covers one finished day, unlike the 28-day
// window the table's other columns use.
export function blogSpeedMap(response) {
  const merged = new Map();
  for (const row of rowsOf(response)) {
    const total = Number(row.metricValues?.[0]?.value) || 0;
    const samples = Number(row.metricValues?.[1]?.value) || 0;
    if (!samples) {
      continue;
    }
    const slow = Number(row.metricValues?.[2]?.value) || 0;
    const id = reportArticleId(row);
    if (!id) {
      continue;
    }
    const entry = merged.get(id) || { total: 0, samples: 0, slow: 0 };
    entry.total += total;
    entry.samples += samples;
    entry.slow += slow;
    merged.set(id, entry);
  }
  return new Map(
    [...merged.entries()].map(([id, entry]) => [
      id,
      {
        avgMs: Math.round(entry.total / entry.samples),
        samples: entry.samples,
        slow: entry.slow,
      },
    ]),
  );
}

// Per-article view counts with the split paths merged, article
// rows only: [{ id, views }]. Non-article pages (apps, the blog
// top, …) are not articles and never appear here.
export function articlePageViews(response) {
  const merged = new Map();
  for (const row of rowsOf(response)) {
    const id = reportArticleId(row);
    if (!id) {
      continue;
    }
    const views = Number(row.metricValues?.[0]?.value) || 0;
    merged.set(id, (merged.get(id) || 0) + views);
  }
  return [...merged.entries()].map(([id, views]) => ({ id, views }));
}

// Bucket label for articles the tag map does not cover.
export const UNTAGGED_LABEL = "タグなし";

// Per-tag rollup of the blog's article views:
// [{ tag, count, totalViews, perArticle, top }] sorted by total
// views, biggest first. An article counts once under each of its
// tags (the blog's own tag index counts the same way). Articles
// with no tags gather under UNTAGGED_LABEL so the genre totals
// still account for every article view. Requires the tag map:
// without it there is nothing honest to group by, so the result
// is empty and the caller hides the section.
export function blogGenreStats(response, tags, titles, origin) {
  if (!tags || typeof tags.get !== "function" || tags.size === 0) {
    return [];
  }
  const groups = new Map();
  for (const { id, views } of articlePageViews(response)) {
    const labels =
      Array.isArray(tags.get(id)) && tags.get(id).length
        ? tags.get(id)
        : [UNTAGGED_LABEL];
    const title = (titles && titles.get(id)) || id;
    for (const label of labels) {
      let group = groups.get(label);
      if (!group) {
        group = { tag: label, count: 0, totalViews: 0, top: null };
        groups.set(label, group);
      }
      group.count += 1;
      group.totalViews += views;
      if (!group.top || views > group.top.views) {
        group.top = { title, views, href: `${origin}/blog/${id}` };
      }
    }
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      perArticle: group.count
        ? Math.round(group.totalViews / group.count)
        : 0,
    }))
    .sort((a, b) => b.totalViews - a.totalViews || b.count - a.count);
}

// The scroll-depth milestones the blog's percent_scrolled
// event reports, paired with the row field each one lands in.
const SCROLL_DEPTH_STEPS = [
  [25, "scroll25"],
  [50, "scroll50"],
  [75, "scroll75"],
  [100, "scroll100"],
];

// Per-article scroll-depth reach counts from the
// percent_scrolled report (rows of pagePath x percent x
// eventCount): a Map of article id -> { scroll25, scroll50,
// scroll75, scroll100 }, each the number of article displays
// that scrolled at least that far in the GA window. Split
// article paths merge under the canonical key exactly like
// articlePageViews, and the same article + milestone sums.
// An article only appears when at least one of its displays
// reported a milestone — nobody scrolling leaves the article
// absent, not zero. Milestones outside the known four are
// ignored.
export function blogScrollMap(response) {
  const merged = new Map();
  for (const row of rowsOf(response)) {
    const percent = Number(row.dimensionValues?.[1]?.value);
    const step = SCROLL_DEPTH_STEPS.find(([value]) => value === percent);
    if (!step) {
      continue;
    }
    const id = reportArticleId(row);
    if (!id) {
      continue;
    }
    const count = Number(row.metricValues?.[0]?.value) || 0;
    let entry = merged.get(id);
    if (!entry) {
      entry = { scroll25: 0, scroll50: 0, scroll75: 0, scroll100: 0 };
      merged.set(id, entry);
    }
    entry[step[1]] += count;
  }
  return merged;
}

// Per-article rows for the blog tab's 記事ごと table, the blog
// counterpart of the Instagram tab's per-post table:
// [{ id, title, href, views, tags, published, scroll25,
// scroll50, scroll75, scroll100, completion, avgSpeedSec,
// slowCount }] sorted by views,
// biggest first (title order breaks ties). Views are the same
// merged per-article counts blogGenreStats rolls up, so the two
// sections always agree. `tags` is the article's genre list
// under the rollup's convention: the tag map's list when it has
// one, and [UNTAGGED_LABEL] when the map exists but does not
// cover the article. When there is no tag map at all, tags is
// empty — the genre is unknown, not "untagged" — and the caller
// shows "—" and offers no genre filter. `published` is the
// article's publication day ("YYYY-MM-DD") read off the title's
// leading date (blogArticleDateKey), null when the title carries
// none. The four scroll fields and `completion` (the 100% reach
// as a percentage of the article's views, one decimal) come from
// the optional scroll-depth map (blogScrollMap): an article the
// map does not cover — or no map at all — keeps them null, and
// the caller renders "—". `avgSpeedSec` (the article's average
// display time in seconds) and `slowCount` (how many of its
// displays took ten seconds or more) come from the optional
// speed map (blogSpeedMap) under the same convention — null
// when uncovered. Note the window differs: the speed map is
// one finished day, not the 28 days the other figures cover.
export function blogArticleList(response, tags, titles, origin, scrollMap, speedMap) {
  const hasMap = Boolean(tags) && typeof tags.get === "function" && tags.size > 0;
  const hasScroll =
    Boolean(scrollMap) && typeof scrollMap.get === "function";
  const hasSpeed = Boolean(speedMap) && typeof speedMap.get === "function";
  return articlePageViews(response)
    .map(({ id, views }) => {
      const own = hasMap ? tags.get(id) : null;
      const title = (titles && titles.get(id)) || id;
      const dateKey = blogArticleDateKey(title);
      const depth = hasScroll ? scrollMap.get(id) : null;
      const depthValue = (field) =>
        depth && Number.isFinite(depth[field]) ? depth[field] : null;
      const scroll100 = depthValue("scroll100");
      const speed = hasSpeed ? speedMap.get(id) : null;
      return {
        id,
        title,
        href: `${origin}/blog/${id}`,
        views,
        tags: !hasMap ? [] : Array.isArray(own) && own.length ? [...own] : [UNTAGGED_LABEL],
        published: dateKey
          ? `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`
          : null,
        scroll25: depthValue("scroll25"),
        scroll50: depthValue("scroll50"),
        scroll75: depthValue("scroll75"),
        scroll100,
        completion:
          scroll100 !== null && views > 0
            ? Math.round((scroll100 / views) * 1000) / 10
            : null,
        avgSpeedSec:
          speed && Number.isFinite(speed.avgMs) ? speed.avgMs / 1000 : null,
        slowCount: speed && Number.isFinite(speed.slow) ? speed.slow : null,
      };
    })
    .sort((a, b) => b.views - a.views || a.title.localeCompare(b.title));
}

// Count / total / per-article views over a blogArticleList, for
// the blog tab's KPI row: the article count and the per-article
// average sit next to the GA totals there, so the average does
// not live only inside the genre section. perArticle is null
// when there are no articles at all.
export function articleViewStats(articles) {
  const rows = Array.isArray(articles) ? articles : [];
  const totalViews = rows.reduce(
    (sum, article) => sum + (Number.isFinite(article?.views) ? article.views : 0),
    0,
  );
  return {
    count: rows.length,
    totalViews,
    perArticle: rows.length ? Math.round(totalViews / rows.length) : null,
  };
}
