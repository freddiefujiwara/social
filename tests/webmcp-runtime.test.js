import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Runtime check for the WebMCP wiring in main.js: with a fake
// document.modelContext, booting the dashboard registers the tools,
// and they read the state the dashboard loaded (and, for a channel's
// full post list, make the same one-channel fetch its tab makes).
// Fixtures follow bootstrap-runtime.test.js.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

const ARTICLE_ID = "2026010812345678901234567";
const ARTICLE_TITLE = "2026-11-10 検証用の記事タイトル";

const jsonResponse = (data) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

const report = (rows) => jsonResponse({ ok: true, data: { rows } });
const reportData = (rows) => ({ ok: true, data: { rows } });
const row = (dimensionValues, metricValues) => ({
  dimensionValues: dimensionValues.map((value) => ({ value })),
  metricValues: metricValues.map((value) => ({ value })),
});

const totalsData = () => ({
  ok: true,
  data: {
    rows: [
      {
        metricValues: [{ value: "1000" }, { value: "100" }, { value: "120" }],
      },
    ],
  },
});

const mediaRow = (id, caption, views) => ({
  id,
  type: "REELS",
  posted_at: "2026-11-23T01:00:00Z",
  caption,
  permalink: `https://www.instagram.com/reel/${id}/`,
  views,
  reach: views,
  likes: 10,
  comments: 1,
  shares: 2,
  saves: 3,
  avg_watch_sec: 8,
  total_watch_sec: 800,
  duration_sec: 20,
});

const instagramSection = () => ({
  freddiefujiwara: 2000,
  media_count: 100,
  views_30d: 5000,
  follows_30d: 10,
  unfollows_30d: 2,
  interactions_30d: { total: 100, likes: 80, comments: 5, shares: 5, saves: 10 },
  demographics: { age_gender: [], top_cities: [], top_countries: [] },
  daily_follows: [],
  recent_media: [
    mediaRow("m1", "一番目の投稿", 300),
    mediaRow("m2", "二番目の投稿", 200),
    mediaRow("m3", "三番目の投稿", 100),
    mediaRow("m4", "全件だけにある投稿", 50),
  ],
});

// The sns_detail overview scope, as the bootstrap's detail
// section carries it: scalars everywhere, each channel's list
// cut to trimmed preview items.
const overviewDetail = () => ({
  ok: true,
  action: "sns_detail",
  detail_scope: "overview",
  collected_at: "2026-11-24T01:00:00Z",
  instagram: {
    freddiefujiwara: 2000,
    media_count: 100,
    views_30d: 5000,
    follows_30d: 10,
    unfollows_30d: 2,
    interactions_30d: {
      total: 100,
      likes: 80,
      comments: 5,
      shares: 5,
      saves: 10,
    },
    demographics: { age_gender: [], top_cities: [], top_countries: [] },
    daily_follows: [],
    recent_media: [
      {
        caption: "一番目の投稿",
        type: "REELS",
        permalink: "https://www.instagram.com/reel/m1/",
        views: 300,
      },
      {
        caption: "二番目の投稿",
        type: "REELS",
        permalink: "https://www.instagram.com/reel/m2/",
        views: 200,
      },
      {
        caption: "三番目の投稿",
        type: "REELS",
        permalink: "https://www.instagram.com/reel/m3/",
        views: 100,
      },
    ],
  },
  youtube: {
    subscribers: 10,
    total_views: 1000,
    video_count: 3,
    recent_videos: [
      { title: "動画A", url: "https://www.youtube.com/watch?v=a", views: 40 },
    ],
  },
  threads: {
    followers: 300,
    views_30d: 900,
    interactions_30d: {
      total: null,
      likes: null,
      replies: null,
      reposts: null,
      quotes: null,
    },
    recent_posts: [
      {
        text: "スレッドの投稿",
        permalink: "https://www.threads.net/t/1",
        views: 50,
      },
    ],
  },
  x: {
    followers: 1800,
    username: "freddiefujiwara",
    recent_posts: [
      { text: "Xの投稿", url: "https://x.com/i/web/status/1", views: 60 },
    ],
    reactions: {},
    unattributed_reactions: [],
    recent_follows: [],
  },
});

// The full bootstrap payload: the six report sections in the
// shapes their own fetchReport calls return, plus the detail
// and history sections.
const bootstrapPayload = (overrides = {}) => ({
  ok: true,
  action: "bootstrap",
  totals: totalsData(),
  daily: reportData([row(["20261110"], ["42"])]),
  pages: reportData([row([`/blog/${ARTICLE_ID}`], ["123"])]),
  speed: reportData([row([`/blog/${ARTICLE_ID}`], ["24600", "2", "1"])]),
  scroll: reportData([
    row([`/blog/${ARTICLE_ID}`, "25"], ["90"]),
    row([`/blog/${ARTICLE_ID}`, "50"], ["60"]),
    row([`/blog/${ARTICLE_ID}`, "75"], ["30"]),
    row([`/blog/${ARTICLE_ID}`, "100"], ["15"]),
  ]),
  sources: reportData([row(["Organic Search"], ["77"])]),
  detail: overviewDetail(),
  history: { ok: true, rows: [] },
  ...overrides,
});

// The boot chain is promise-driven, so a bounded run of
// microtask turns settles it without the (faked) clock moving.
async function until(fn, turns = 2000) {
  for (let i = 0; i < turns; i += 1) {
    if (fn()) {
      return;
    }
    await Promise.resolve();
  }
  throw new Error("timed out waiting for condition");
}

function bootPage() {
  document.documentElement.innerHTML = html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<!doctype html>/i, "");
  localStorage.clear();
  sessionStorage.clear();
  // A previous scenario's tab selection lives in the URL path
  // (tab activation rewrites it); every scenario starts from
  // the plain root, on the overview tab.
  window.history.replaceState(null, "", "/");
}

// The blog-side fetches that are not part of the bootstrap:
// the RSS feed, the titles payload and the translation status.
function stubBlogSide(url) {
  const text = String(url);
  if (text.includes("o=rss")) {
    return {
      ok: true,
      text: async () =>
        `<rss><channel><item><title>${ARTICLE_TITLE}</title>` +
        `<link>https://freddiefujiwara.com/blog/${ARTICLE_ID}</link></item></channel></rss>`,
    };
  }
  if (text.includes("o=titles")) {
    return jsonResponse({
      titles: { [ARTICLE_ID]: ARTICLE_TITLE },
      tags: { [ARTICLE_ID]: ["川口"] },
    });
  }
  if (text.includes("o=translation-status")) {
    return jsonResponse({});
  }
  return null;
}

describe("WebMCP tools (runtime)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.modelContext;
  });

  it("registers the tools and serves the loaded dashboard", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    localStorage.setItem("ga-session-token", "test-session-token");
    const tools = new Map();
    document.modelContext = {
      registerTool: vi.fn((tool) => {
        tools.set(tool.name, tool);
      }),
    };
    const detailScopes = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const side = stubBlogSide(url);
        if (side) {
          return side;
        }
        const params = new URL(String(url)).searchParams;
        const action = params.get("action");
        if (action === "bootstrap") {
          return jsonResponse(bootstrapPayload());
        }
        if (action === "sns_detail") {
          detailScopes.push(params.get("scope"));
          return jsonResponse({
            ok: true,
            action: "sns_detail",
            detail_scope: "instagram",
            collected_at: "2026-11-24T01:00:00Z",
            instagram: instagramSection(),
          });
        }
        return report([]);
      }),
    );

    await import("../src/main.js");
    expect([...tools.keys()]).toEqual([
      "get_social_overview",
      "list_sns_posts",
      "list_blog_articles",
      "get_follower_history",
    ]);
    await until(() =>
      document
        .getElementById("blog-article-body")
        .textContent.includes(ARTICLE_TITLE),
    );

    const overview = await tools.get("get_social_overview").execute({});
    expect(overview.blogLast28Days).toEqual({ views: 1000, users: 100, sessions: 120 });
    expect(overview.sns.followers.instagram).toBe(2000);

    const articles = await tools.get("list_blog_articles").execute({});
    expect(articles.articles[0]).toMatchObject({ title: ARTICLE_TITLE, views: 123, tags: ["川口"] });

    const posts = await tools.get("list_sns_posts").execute({ platform: "instagram", limit: 4 });
    expect(detailScopes).toEqual(["instagram"]);
    expect(posts.fullListLoaded).toBe(true);
    expect(posts.posts.map((post) => post.text)).toEqual([
      "一番目の投稿",
      "二番目の投稿",
      "三番目の投稿",
      "全件だけにある投稿",
    ]);

    expect(await tools.get("get_follower_history").execute({})).toEqual({ days: [] });

    // After sign-out the loaded numbers stay in memory but are not served.
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect((await tools.get("get_social_overview").execute({})).error).toMatch(/Sign in/);
  });
});
