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

// A saved owner session as the app saves it: the token plus its end
// time, recorded beside it for that same token.
function saveOwnerSession(token, expiresAt = "2099-01-01T00:00:00Z") {
  localStorage.setItem("ga-session-token", token);
  localStorage.setItem("ga-session-expires-at", JSON.stringify({ token, expiresAt }));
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
    saveOwnerSession("test-session-token");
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
      "issue_share_link",
      "revoke_share_link",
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

// Session lifetime: an expired share link, a fetch that lands after
// its session ended, and a switch to another sign-in must never let
// one session's numbers reach a tool call (or the screen) of another.
describe("WebMCP tools across session changes (runtime)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.modelContext;
    delete window.google;
  });

  function installModelContext() {
    const tools = new Map();
    document.modelContext = {
      registerTool: vi.fn((tool) => {
        tools.set(tool.name, tool);
      }),
    };
    return tools;
  }

  function deferred() {
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  // Lets the promise chains run with the (faked) clock standing still.
  async function flush(turns = 500) {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  }

  // A bootstrap payload whose GA totals carry the given view count,
  // so each session's numbers can be told apart.
  const payloadWithViews = (views) =>
    bootstrapPayload({
      totals: {
        ok: true,
        data: {
          rows: [
            {
              metricValues: [
                { value: String(views) },
                { value: "100" },
                { value: "120" },
              ],
            },
          ],
        },
      },
    });

  // Routes the bridge requests by what they ask for. handlers:
  // bootstrap(params), validate(params), snsDetail(params),
  // exchange(params); anything else answers an empty report.
  function stubBridge(handlers) {
    const calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const side = stubBlogSide(url);
        if (side) {
          return side;
        }
        const params = new URL(String(url)).searchParams;
        const action = params.get("action");
        calls.push(action);
        if (action === "bootstrap" && handlers.bootstrap) {
          return jsonResponse(await handlers.bootstrap(params));
        }
        if (action === "sns_detail" && handlers.snsDetail) {
          return jsonResponse(await handlers.snsDetail(params));
        }
        if (action === "exchange_session" && handlers.exchange) {
          return jsonResponse(await handlers.exchange(params));
        }
        if (action === "revoke_session") {
          return jsonResponse({ ok: true });
        }
        if (!action && params.get("share_token") && params.get("limit") === "1" && handlers.validate) {
          return jsonResponse(await handlers.validate(params));
        }
        if (!action && !params.get("session_token") && !params.get("share_token")) {
          return jsonResponse({ ok: false, status: 401, error: "sign in" });
        }
        return report([]);
      }),
    );
    return calls;
  }

  const blogLoaded = () =>
    document.getElementById("blog-article-body").textContent.includes(ARTICLE_TITLE);

  it("refuses once a share link's expiry passes, with the token unchanged", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-token-a");
    const tools = installModelContext();
    stubBridge({
      validate: () => ({ ok: true, _share: { expires_at: "2026-12-19T01:00:00Z" } }),
      bootstrap: () => payloadWithViews(1000),
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(1000);

    // Only the clock moves: the share token itself is still the same.
    vi.setSystemTime(new Date("2026-12-19T01:00:01Z"));
    const result = await tools.get("get_social_overview").execute({});
    expect(result.error).toMatch(/expired/);
    expect(result.blogLast28Days).toBeUndefined();
    expect((await tools.get("list_blog_articles").execute({})).error).toBeTruthy();
    // The page lands where a dead link lands, and the loaded numbers are gone.
    expect(document.getElementById("share-expired").hidden).toBe(false);
    expect(document.getElementById("dashboard").hidden).toBe(true);
    expect(overviewState.gaTotals).toBeNull();
  });

  it("drops a dashboard load that lands after sign-out", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    saveOwnerSession("session-a");
    const tools = installModelContext();
    const pending = deferred();
    let bootstrapStarted = false;
    stubBridge({
      bootstrap: () => {
        bootstrapStarted = true;
        return pending.promise;
      },
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(() => bootstrapStarted);
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    pending.resolve(payloadWithViews(1000));
    await flush();

    expect(overviewState.gaTotals).toBeNull();
    expect(overviewState.detail).toBeNull();
    expect(document.getElementById("dashboard").hidden).toBe(true);
    expect(document.getElementById("gate").hidden).toBe(false);
    expect((await tools.get("get_social_overview").execute({})).error).toBeTruthy();
  });

  it("never serves the old session's numbers after signing in again", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    const tools = installModelContext();
    let signIn = null;
    window.google = {
      accounts: {
        id: {
          initialize: ({ callback }) => {
            signIn = callback;
          },
          renderButton: () => {},
          disableAutoSelect: () => {},
        },
      },
    };
    const pendingB = deferred();
    stubBridge({
      exchange: (params) => ({
        ok: true,
        session_token: `session-${params.get("id_token")}`,
        expires_at: "2099-01-01T00:00:00Z",
      }),
      bootstrap: (params) =>
        params.get("session_token") === "session-a" ? payloadWithViews(1000) : pendingB.promise,
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(() => signIn !== null);
    signIn({ credential: "a" });
    await until(blogLoaded);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(1000);

    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    signIn({ credential: "b" });
    await flush();
    // Session b is signed in but its own numbers have not landed yet.
    const during = await tools.get("get_social_overview").execute({});
    expect(during.error).toBeTruthy();
    expect(during.blogLast28Days).toBeUndefined();

    pendingB.resolve(payloadWithViews(2000));
    // The blog table still holds session a's rows on the hidden page,
    // so wait on session b's own totals instead.
    await until(() => overviewState.gaTotals?.views === 2000);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(2000);
  });

  it("ends a restored session the bridge refuses, and serves nothing after", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    saveOwnerSession("session-a");
    const tools = installModelContext();
    stubBridge({
      bootstrap: () => payloadWithViews(1000),
      snsDetail: () => ({ ok: false, status: 401, error: "session expired" }),
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);

    const posts = await tools.get("list_sns_posts").execute({ platform: "instagram" });
    expect(posts.error).toBeTruthy();
    expect(posts.posts).toBeUndefined();
    expect(document.getElementById("gate").hidden).toBe(false);
    expect(document.getElementById("gate-error").textContent).toContain("有効期限");
    expect(localStorage.getItem("ga-session-token")).toBeFalsy();
    expect(overviewState.gaTotals).toBeNull();
    expect((await tools.get("get_social_overview").execute({})).error).toBeTruthy();
  });

  it("keeps a channel list fetched before sign-out out of the state", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    saveOwnerSession("session-a");
    const tools = installModelContext();
    const pendingDetail = deferred();
    let detailStarted = false;
    stubBridge({
      bootstrap: () => payloadWithViews(1000),
      snsDetail: () => {
        detailStarted = true;
        return pendingDetail.promise;
      },
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);

    const call = tools.get("list_sns_posts").execute({ platform: "instagram" });
    await until(() => detailStarted);
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    pendingDetail.resolve({
      ok: true,
      action: "sns_detail",
      detail_scope: "instagram",
      collected_at: "2026-11-24T01:00:00Z",
      instagram: instagramSection(),
    });
    expect((await call).error).toBeTruthy();
    await flush();
    expect(overviewState.detail).toBeNull();
    expect(overviewState.detailScopes.instagram).toBe(false);
  });

  // --- End times carried across a restore, and sessions without one ---

  it("answers from a fresh request when a restored session has no known end time", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    // Saved by an older build: the token alone, no end time.
    localStorage.setItem("ga-session-token", "legacy-session");
    const tools = installModelContext();
    let views = 1000;
    let bootstraps = 0;
    const calls = stubBridge({
      bootstrap: () => {
        bootstraps += 1;
        return payloadWithViews(views);
      },
      snsDetail: () => ({
        ok: true,
        action: "sns_detail",
        detail_scope: "instagram",
        collected_at: "2026-11-24T01:00:00Z",
        instagram: instagramSection(),
      }),
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);
    expect(bootstraps).toBe(1);

    // The bridge now holds other numbers than the page loaded.
    views = 2000;
    const overview = await tools.get("get_social_overview").execute({});
    expect(bootstraps).toBe(2);
    expect(overview.blogLast28Days.views).toBe(2000);
    expect(overview.sns.followers.instagram).toBe(2000);
    // The fresh answer is not written into the page's own state.
    expect(overviewState.gaTotals.views).toBe(1000);

    const articles = await tools.get("list_blog_articles").execute({});
    expect(bootstraps).toBe(3);
    expect(articles.articles[0]).toMatchObject({ title: ARTICLE_TITLE, views: 123, tags: ["川口"] });

    const posts = await tools.get("list_sns_posts").execute({ platform: "instagram", limit: 4 });
    expect(bootstraps).toBe(4);
    expect(calls.filter((action) => action === "sns_detail")).toHaveLength(1);
    expect(posts.posts.map((post) => post.text)).toContain("全件だけにある投稿");
    // The channel list fetched for the tool did not land on the page.
    expect(overviewState.detailScopes.instagram).toBe(false);

    expect(await tools.get("get_follower_history").execute({})).toEqual({ days: [] });
    expect(bootstraps).toBe(5);
  });

  it("ends a session with no known end time that the bridge refuses on a tool call", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    localStorage.setItem("ga-session-token", "legacy-session");
    const tools = installModelContext();
    let refuse = false;
    stubBridge({
      bootstrap: () =>
        refuse ? { ok: false, status: 401, error: "session expired" } : payloadWithViews(1000),
    });

    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);

    // Revoked server-side: the page still holds its numbers.
    refuse = true;
    const result = await tools.get("get_social_overview").execute({});
    expect(result.error).toBeTruthy();
    expect(result.blogLast28Days).toBeUndefined();
    expect(document.getElementById("gate").hidden).toBe(false);
    expect(document.getElementById("gate-error").textContent).toContain("有効期限");
    expect(localStorage.getItem("ga-session-token")).toBeFalsy();
    expect(overviewState.gaTotals).toBeNull();
    expect((await tools.get("list_blog_articles").execute({})).error).toBeTruthy();
  });

  it("refuses a fresh answer when a channel request refuses the session", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    localStorage.setItem("ga-session-token", "legacy-session");
    const tools = installModelContext();
    stubBridge({
      bootstrap: () => payloadWithViews(1000),
      snsDetail: () => ({ ok: false, status: 403, error: "revoked" }),
    });

    await import("../src/main.js");
    await until(blogLoaded);
    const posts = await tools.get("list_sns_posts").execute({ platform: "instagram" });
    expect(posts.error).toBeTruthy();
    expect(posts.posts).toBeUndefined();
    expect(document.getElementById("gate").hidden).toBe(false);
  });

  it("gives no fresh answer when the session changes while it is fetched", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    localStorage.setItem("ga-session-token", "legacy-session");
    const tools = installModelContext();
    let pending = null;
    stubBridge({
      bootstrap: () => {
        if (pending) {
          return pending.promise;
        }
        return payloadWithViews(1000);
      },
    });

    await import("../src/main.js");
    await until(blogLoaded);
    pending = deferred();
    const call = tools.get("get_social_overview").execute({});
    await flush();
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    pending.resolve(payloadWithViews(2000));
    const result = await call;
    expect(result.error).toBeTruthy();
    expect(result.blogLast28Days).toBeUndefined();
  });

  it("saves the end time with a new sign-in and restores it with the session", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    let signIn = null;
    window.google = {
      accounts: {
        id: {
          initialize: ({ callback }) => {
            signIn = callback;
          },
          renderButton: () => {},
          disableAutoSelect: () => {},
        },
      },
    };
    installModelContext();
    stubBridge({
      exchange: () => ({ ok: true, session_token: "session-new", expires_at: "2027-01-18T00:00:00Z" }),
      bootstrap: () => payloadWithViews(1000),
    });
    await import("../src/main.js");
    await until(() => signIn !== null);
    signIn({ credential: "a" });
    await until(blogLoaded);
    expect(localStorage.getItem("ga-session-token")).toBe("session-new");
    expect(JSON.parse(localStorage.getItem("ga-session-expires-at"))).toEqual({
      token: "session-new",
      expiresAt: "2027-01-18T00:00:00Z",
    });

    // A reload restores the session with that same end time: the
    // tools answer from the loaded page (no extra request) until it
    // passes, and refuse after.
    const saved = {
      token: localStorage.getItem("ga-session-token"),
      expiry: localStorage.getItem("ga-session-expires-at"),
    };
    vi.resetModules();
    bootPage();
    localStorage.setItem("ga-session-token", saved.token);
    localStorage.setItem("ga-session-expires-at", saved.expiry);
    const tools = installModelContext();
    let bootstraps = 0;
    stubBridge({
      bootstrap: () => {
        bootstraps += 1;
        return payloadWithViews(1000);
      },
    });
    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(1000);
    expect(bootstraps).toBe(1);

    vi.setSystemTime(new Date("2027-01-18T00:00:01Z"));
    const result = await tools.get("get_social_overview").execute({});
    expect(result.error).toMatch(/expired/);
    expect(document.getElementById("gate").hidden).toBe(false);
    expect(overviewState.gaTotals).toBeNull();
    expect(localStorage.getItem("ga-session-token")).toBeFalsy();
  });

  it("does not resume a restored session whose saved end time has passed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    saveOwnerSession("session-old", "2026-12-18T00:00:00Z");
    const tools = installModelContext();
    let bootstraps = 0;
    stubBridge({
      bootstrap: () => {
        bootstraps += 1;
        return payloadWithViews(1000);
      },
    });
    await import("../src/main.js");
    await until(() => !document.getElementById("gate").hidden);
    expect(bootstraps).toBe(0);
    expect(document.getElementById("gate-error").textContent).toContain("有効期限");
    expect(localStorage.getItem("ga-session-token")).toBeFalsy();
    expect((await tools.get("get_social_overview").execute({})).error).toBeTruthy();
  });

  it("restores a saved share link with its saved end time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    sessionStorage.setItem("ga-share-token", "share-a");
    sessionStorage.setItem(
      "ga-share-expires-at",
      JSON.stringify({ token: "share-a", expiresAt: "2026-12-19T01:00:00Z" }),
    );
    const tools = installModelContext();
    let bootstraps = 0;
    stubBridge({
      // This bridge answers without an end time: the saved one holds.
      validate: () => ({ ok: true }),
      bootstrap: () => {
        bootstraps += 1;
        return payloadWithViews(1000);
      },
    });
    await import("../src/main.js");
    await until(blogLoaded);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(1000);
    expect(bootstraps).toBe(1);
    vi.setSystemTime(new Date("2026-12-19T01:00:01Z"));
    expect((await tools.get("get_social_overview").execute({})).error).toMatch(/expired/);
    expect(document.getElementById("share-expired").hidden).toBe(false);
  });

  it("saves a share link's end time once the bridge confirms it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-b");
    installModelContext();
    stubBridge({
      validate: () => ({ ok: true, _share: { expires_at: "2026-12-19T02:00:00Z" } }),
      bootstrap: () => payloadWithViews(1000),
    });
    await import("../src/main.js");
    await until(blogLoaded);
    expect(JSON.parse(sessionStorage.getItem("ga-share-expires-at"))).toEqual({
      token: "share-b",
      expiresAt: "2026-12-19T02:00:00Z",
    });
  });

  it("does not try a saved share copy whose end time has passed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    sessionStorage.setItem("ga-share-token", "share-old");
    sessionStorage.setItem(
      "ga-share-expires-at",
      JSON.stringify({ token: "share-old", expiresAt: "2026-12-18T00:00:00Z" }),
    );
    installModelContext();
    const calls = stubBridge({ validate: () => ({ ok: true }) });
    await import("../src/main.js");
    await until(() => !document.getElementById("gate").hidden);
    expect(calls).toEqual([]);
    expect(sessionStorage.getItem("ga-share-token")).toBeFalsy();
  });

  it("shows the expired screen without asking the bridge when the saved link is reloaded past its end time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    // A reload: the same share link is still in the address, and its
    // saved copy carries an end time that has already passed.
    window.history.replaceState(null, "", "/#share=share-old");
    sessionStorage.setItem("ga-share-token", "share-old");
    sessionStorage.setItem(
      "ga-share-expires-at",
      JSON.stringify({ token: "share-old", expiresAt: "2026-12-18T00:00:00Z" }),
    );
    const tools = installModelContext();
    const calls = stubBridge({
      validate: () => ({ ok: true, _share: { expires_at: "2099-01-01T00:00:00Z" } }),
      bootstrap: () => payloadWithViews(1000),
    });
    await import("../src/main.js");
    await until(() => !document.getElementById("share-expired").hidden);
    await flush();
    expect(calls).toEqual([]);
    expect(document.getElementById("dashboard").hidden).toBe(true);
    expect(sessionStorage.getItem("ga-share-token")).toBeFalsy();
    expect((await tools.get("get_social_overview").execute({})).error).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it("keeps the saved end time when the saved link is reloaded before it ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-a");
    sessionStorage.setItem("ga-share-token", "share-a");
    sessionStorage.setItem(
      "ga-share-expires-at",
      JSON.stringify({ token: "share-a", expiresAt: "2026-12-19T01:00:00Z" }),
    );
    const tools = installModelContext();
    let validations = 0;
    stubBridge({
      // This bridge answers without an end time: the saved one holds.
      validate: () => {
        validations += 1;
        // Saved again while the check runs, with the same end time.
        expect(JSON.parse(sessionStorage.getItem("ga-share-expires-at"))).toEqual({
          token: "share-a",
          expiresAt: "2026-12-19T01:00:00Z",
        });
        return { ok: true };
      },
      bootstrap: () => payloadWithViews(1000),
    });
    await import("../src/main.js");
    await until(blogLoaded);
    expect(validations).toBe(1);
    expect((await tools.get("get_social_overview").execute({})).blogLast28Days.views).toBe(1000);
    vi.setSystemTime(new Date("2026-12-19T01:00:01Z"));
    expect((await tools.get("get_social_overview").execute({})).error).toMatch(/expired/);
    expect(document.getElementById("share-expired").hidden).toBe(false);
  });

  it("asks the bridge about a different link even when the saved one has ended", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-new");
    sessionStorage.setItem("ga-share-token", "share-old");
    sessionStorage.setItem(
      "ga-share-expires-at",
      JSON.stringify({ token: "share-old", expiresAt: "2026-12-18T00:00:00Z" }),
    );
    installModelContext();
    let validations = 0;
    stubBridge({
      validate: () => {
        validations += 1;
        return { ok: true, _share: { expires_at: "2026-12-19T02:00:00Z" } };
      },
      bootstrap: () => payloadWithViews(1000),
    });
    await import("../src/main.js");
    await until(blogLoaded);
    expect(validations).toBe(1);
    expect(JSON.parse(sessionStorage.getItem("ga-share-expires-at"))).toEqual({
      token: "share-new",
      expiresAt: "2026-12-19T02:00:00Z",
    });
  });

  it("commits nothing when a share link expires between a fetch and its commit", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-c");
    const tools = installModelContext();
    const pending = deferred();
    let bootstrapStarted = false;
    stubBridge({
      validate: () => ({ ok: true, _share: { expires_at: "2026-12-19T01:00:00Z" } }),
      bootstrap: () => {
        bootstrapStarted = true;
        return pending.promise;
      },
    });
    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(() => bootstrapStarted);
    vi.setSystemTime(new Date("2026-12-19T01:00:01Z"));
    pending.resolve(payloadWithViews(1000));
    await flush();
    expect(overviewState.gaTotals).toBeNull();
    expect(overviewState.detail).toBeNull();
    expect(overviewState.historyRows).toBeNull();
    expect(document.getElementById("dashboard").hidden).toBe(true);
    expect(document.getElementById("share-expired").hidden).toBe(false);
    expect((await tools.get("get_social_overview").execute({})).error).toBeTruthy();
  });

  it("commits no channel list when a share link expires while it is fetched", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T00:00:00Z"));
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-d");
    const tools = installModelContext();
    const pendingDetail = deferred();
    let detailStarted = false;
    stubBridge({
      validate: () => ({ ok: true, _share: { expires_at: "2026-12-19T01:00:00Z" } }),
      bootstrap: () => payloadWithViews(1000),
      snsDetail: () => {
        detailStarted = true;
        return pendingDetail.promise;
      },
    });
    await import("../src/main.js");
    const { overviewState } = await import("../src/overview-state.js");
    await until(blogLoaded);
    const call = tools.get("list_sns_posts").execute({ platform: "instagram" });
    await until(() => detailStarted);
    vi.setSystemTime(new Date("2026-12-19T01:00:01Z"));
    pendingDetail.resolve({
      ok: true,
      action: "sns_detail",
      detail_scope: "instagram",
      collected_at: "2026-11-24T01:00:00Z",
      instagram: instagramSection(),
    });
    const result = await call;
    expect(result.error).toBeTruthy();
    expect(result.posts).toBeUndefined();
    await flush();
    expect(overviewState.detail).toBeNull();
    expect(overviewState.detailScopes.instagram).toBe(false);
  });
});

// The owner-only write tools as main.js wires them: they act for the
// owner session saved on this device only, update the access-link card
// as its buttons do, never return the link, and send nothing for a
// share session, after sign-out, after another tab replaced the saved
// session, or in hide-numbers mode. Mocked bridge only.
describe("WebMCP write tools (runtime)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.modelContext;
  });

  const SECRET = "issued-share-secret";

  function installModelContext() {
    const tools = new Map();
    document.modelContext = {
      registerTool: vi.fn((tool) => {
        tools.set(tool.name, tool);
      }),
    };
    return tools;
  }

  function stubBridge({ shareAnswer = () => ({ ok: true }) } = {}) {
    const shareCalls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const side = stubBlogSide(url);
        if (side) {
          return side;
        }
        const params = new URL(String(url)).searchParams;
        const action = params.get("action");
        if (action === "issue_share" || action === "revoke_share") {
          shareCalls.push({ action, session: params.get("session_token") });
          return jsonResponse(await shareAnswer(action, params));
        }
        if (action === "bootstrap") {
          return jsonResponse(bootstrapPayload());
        }
        if (action === "revoke_session") {
          return jsonResponse({ ok: true });
        }
        if (!action && params.get("share_token") && params.get("limit") === "1") {
          return jsonResponse({ ok: true, _share: { expires_at: "2099-01-01T00:00:00Z" } });
        }
        return report([]);
      }),
    );
    return shareCalls;
  }

  const blogLoaded = () =>
    document.getElementById("blog-article-body").textContent.includes(ARTICLE_TITLE);

  async function bootOwner(options) {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    saveOwnerSession("session-a");
    const tools = installModelContext();
    const shareCalls = stubBridge(options);
    await import("../src/main.js");
    await until(blogLoaded);
    return { tools, shareCalls };
  }

  it("issues and turns off the access link for the owner, updating the card", async () => {
    const { tools, shareCalls } = await bootOwner({
      shareAnswer: (action) =>
        action === "issue_share"
          ? { ok: true, share_token: SECRET, expires_at: "2099-01-01T00:00:00Z" }
          : { ok: true },
    });
    expect(document.getElementById("share-card").hidden).toBe(false);

    const issued = await tools.get("issue_share_link").execute({});
    expect(issued).toMatchObject({ ok: true, expiresAt: "2099-01-01T00:00:00Z" });
    expect(JSON.stringify(issued)).not.toContain(SECRET);
    expect(JSON.stringify(issued)).not.toContain("session-a");
    expect(shareCalls).toEqual([{ action: "issue_share", session: "session-a" }]);
    expect(document.getElementById("share-issued").hidden).toBe(false);
    expect(document.getElementById("share-url").value).toContain(`#share=${SECRET}`);

    expect(await tools.get("revoke_share_link").execute({})).toEqual({ ok: true, revoked: true });
    expect(shareCalls[1]).toEqual({ action: "revoke_share", session: "session-a" });
    expect(document.getElementById("share-issued").hidden).toBe(true);
    expect(document.getElementById("share-status").textContent).toBe("無効化しました");
  });

  it("sends nothing after sign-out", async () => {
    const { tools, shareCalls } = await bootOwner();
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect((await tools.get("issue_share_link").execute({})).error).toMatch(/Sign in/);
    expect((await tools.get("revoke_share_link").execute({})).error).toMatch(/Sign in/);
    expect(shareCalls).toEqual([]);
  });

  it("sends nothing once another tab replaced the saved session", async () => {
    const { tools, shareCalls } = await bootOwner();
    saveOwnerSession("session-b");
    expect((await tools.get("issue_share_link").execute({})).error).toMatch(/Sign in/);
    expect(shareCalls).toEqual([]);
  });

  it("does not show a link on the card when the owner signs out during the request", async () => {
    let release;
    const { tools, shareCalls } = await bootOwner({
      shareAnswer: () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, share_token: SECRET, expires_at: "2099-01-01T00:00:00Z" });
        }),
    });
    const pending = tools.get("issue_share_link").execute({});
    await until(() => shareCalls.length === 1);
    document.getElementById("logout").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    release();
    const result = await pending;
    expect(result.error).toMatch(/Sign in/);
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(document.getElementById("share-url").value).toBe("");
  });

  it("stays silent in hide-numbers mode", async () => {
    const { tools, shareCalls } = await bootOwner();
    document.getElementById("privacy-toggle").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect((await tools.get("issue_share_link").execute({})).error).toMatch(/hide-numbers/);
    expect(shareCalls).toEqual([]);
  });

  it("refuses a share-link session", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    bootPage();
    window.history.replaceState(null, "", "/#share=share-token-a");
    const tools = installModelContext();
    const shareCalls = stubBridge();
    await import("../src/main.js");
    await until(blogLoaded);
    expect((await tools.get("issue_share_link").execute({})).error).toMatch(/Only the owner/);
    expect((await tools.get("revoke_share_link").execute({})).error).toMatch(/Only the owner/);
    expect(shareCalls).toEqual([]);
  });
});
