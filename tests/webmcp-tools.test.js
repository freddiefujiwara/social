import { describe, expect, it, vi } from "vitest";
import { clampInt, createSocialWebMcpTools, trimText } from "../src/webmcpTools.js";
import { registerWebMcpTools } from "../src/webmcp.js";

const media = (id, caption, views, extra = {}) => ({
  id,
  type: "REELS",
  caption,
  permalink: `https://www.instagram.com/reel/${id}/`,
  posted_at: "2026-11-23T01:00:00Z",
  views,
  likes: 10,
  comments: 2,
  ...extra,
});

function loadedState(overrides = {}) {
  return {
    gaTotals: { views: 1000, users: 100, sessions: 120 },
    detail: {
      collected_at: "2026-11-24T01:00:00Z",
      instagram: {
        freddiefujiwara: 2000,
        media_count: 100,
        views_30d: 5000,
        reach_30d: 4000,
        accounts_engaged_30d: 300,
        follows_30d: 10,
        unfollows_30d: 2,
        non_follower_pct: 70.5,
        recent_media: [media("m1", "一番目", 300), media("m2", "二番目", 500)],
      },
      youtube: {
        subscribers: 10,
        recent_videos: [{ title: "動画A", url: "https://www.youtube.com/watch?v=a", published_at: "2026-11-01", views: 40, likes: 3, comments: 1 }],
      },
      threads: { followers: 300, recent_posts: [{ text: "スレッド", permalink: "https://www.threads.net/t/1", views: 50, likes: 4, replies: 5 }] },
      x: { followers: 1800, recent_posts: [{ text: "Xの投稿", url: "https://x.com/i/web/status/1", views: null }] },
      tiktok: { followers: "n/a", recent_videos: "junk" },
    },
    detailScopes: { instagram: true, youtube: true, threads: true, x: true, tiktok: true },
    detailSettled: true,
    detailFailed: false,
    historyRows: [
      { collected_at: "2026-11-22T00:00:00Z", total_followers: 4000, ig_followers: 1990 },
      { collected_at: "2026-11-23T00:00:00Z", total_followers: 4005, ig_followers: 1995, youtube_subscribers: 10, threads_followers: 300, x_followers: 1700 },
      { collected_at: "2026-11-23T06:00:00Z", total_followers: 4010, ig_followers: 2000 },
      { collected_at: 5 },
      null,
    ],
    historySettled: true,
    historyFailed: false,
    blogSettled: true,
    blogFailed: false,
    ...overrides,
  };
}

const articles = [
  { id: "a", title: "2026-11-10 川口の記事", href: "https://freddiefujiwara.com/blog/a", views: 123, tags: ["川口"], published: "2026-11-10", completion: 12.2 },
  { id: "b", title: "2026-11-20 AIの記事", href: "https://freddiefujiwara.com/blog/b", views: 50, tags: ["AI"], published: "2026-11-20", completion: null },
  { id: "c", title: "古い記事", href: "https://freddiefujiwara.com/blog/c", views: 80, tags: ["AI"], published: null, completion: 40 },
];

function build(stateOverrides = {}, deps = {}) {
  const state = loadedState(stateOverrides);
  const tools = createSocialWebMcpTools({ state, getBlogArticles: () => articles, ...deps });
  const tool = (name) => tools.find((t) => t.name === name);
  return { state, tools, tool };
}

describe("social WebMCP tools", () => {
  it("defines 4 read-only tools with schemas", () => {
    const { tools } = build();
    expect(tools.map((t) => t.name)).toEqual([
      "get_social_overview",
      "list_sns_posts",
      "list_blog_articles",
      "get_follower_history",
    ]);
    for (const t of tools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.inputSchema.type).toBe("object");
    }
    expect(tools[1].annotations.untrustedContentHint).toBe(true);
  });

  it("registers all tools with a fake modelContext and unregisters on abort", () => {
    const registerTool = vi.fn();
    const controller = registerWebMcpTools(build().tools, { scope: { document: { modelContext: { registerTool } } } });
    expect(registerTool).toHaveBeenCalledTimes(4);
    controller.abort();
    expect(registerTool.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("clamps numbers and trims text", () => {
    expect(clampInt("3", 10, 1, 50)).toBe(3);
    expect(clampInt(null, 10, 1, 50)).toBe(1);
    expect(clampInt(undefined, 10, 1, 50)).toBe(10);
    expect(clampInt(99, 10, 1, 50)).toBe(50);
    expect(trimText("  a \n b  ")).toBe("a b");
    expect(trimText("x".repeat(250))).toHaveLength(201);
    expect(trimText(5)).toBe("");
  });

  it("get_social_overview returns GA and SNS numbers", async () => {
    const result = await build().tool("get_social_overview").execute({});
    expect(result.blogLast28Days).toEqual({ views: 1000, users: 100, sessions: 120 });
    expect(result.sns.totalFollowers).toBe(2000 + 300 + 10 + 1800);
    expect(result.sns.followers).toEqual({ instagram: 2000, threads: 300, youtube: 10, x: 1800, tiktok: null });
    expect(result.sns.instagramLast30Days).toEqual({
      posts: 100, views: 5000, reach: 4000, accountsEngaged: 300, follows: 10, unfollows: 2, nonFollowerPct: 70.5,
    });
    expect(result.sns.collectedAt).toBe("2026-11-24T01:00:00Z");
  });

  it("get_social_overview reports SNS load state alongside the GA numbers", async () => {
    expect((await build({ detailSettled: false }).tool("get_social_overview").execute()).sns).toEqual({
      error: "SNS data is still loading. Try again in a moment.",
    });
    expect((await build({ detailFailed: true }).tool("get_social_overview").execute()).sns).toEqual({
      error: "SNS data could not be loaded.",
    });
    const noDetail = await build({ detail: null }).tool("get_social_overview").execute();
    expect(noDetail.sns.error).toBe("SNS data could not be loaded.");
  });

  it("list_sns_posts sorts by views and shapes every network", async () => {
    const { tool } = build();
    const ig = await tool("list_sns_posts").execute({ platform: "instagram", limit: 1 });
    expect(ig).toEqual({
      platform: "instagram",
      fullListLoaded: true,
      posts: [{ text: "二番目", url: "https://www.instagram.com/reel/m2/", postedAt: "2026-11-23T01:00:00Z", type: "REELS", views: 500, likes: 10, comments: 2 }],
    });
    const yt = await tool("list_sns_posts").execute({ platform: "youtube" });
    expect(yt.posts[0]).toEqual({ text: "動画A", url: "https://www.youtube.com/watch?v=a", postedAt: "2026-11-01", type: null, views: 40, likes: 3, comments: 1 });
    const th = await tool("list_sns_posts").execute({ platform: "threads" });
    expect(th.posts[0].comments).toBe(5);
    const x = await tool("list_sns_posts").execute({ platform: "x" });
    expect(x.posts[0]).toMatchObject({ text: "Xの投稿", views: null, likes: null, postedAt: null });
    expect((await tool("list_sns_posts").execute({ platform: "tiktok" })).posts).toEqual([]);
    expect((await tool("list_sns_posts").execute({ platform: "facebook" })).error).toMatch(/platform must be one of/);
    expect((await tool("list_sns_posts").execute()).error).toMatch(/platform/);
  });

  it("list_sns_posts fetches a channel's full list the way its tab does", async () => {
    const ensurePlatformScope = vi.fn(async (platform) => {
      state.detailScopes[platform] = true;
      state.detail.instagram.recent_media.push(media("m3", "全件だけ", 900, { url: 7, permalink: undefined }));
    });
    const { state, tool } = build(
      { detailScopes: { instagram: false, youtube: false, threads: false, x: false, tiktok: false } },
      { ensurePlatformScope },
    );
    const result = await tool("list_sns_posts").execute({ platform: "instagram" });
    expect(ensurePlatformScope).toHaveBeenCalledWith("instagram");
    expect(result.fullListLoaded).toBe(true);
    expect(result.posts[0]).toMatchObject({ text: "全件だけ", url: null });

    const stillPreview = build({ detailScopes: { instagram: false } });
    const preview = await stillPreview.tool("list_sns_posts").execute({ platform: "instagram" });
    expect(preview.fullListLoaded).toBe(false);
    expect(preview.posts).toHaveLength(2);
  });

  it("list_blog_articles sorts, filters by tag and trims", async () => {
    const { tool } = build();
    const byViews = await tool("list_blog_articles").execute({});
    expect(byViews.total).toBe(3);
    expect(byViews.articles.map((a) => a.url.slice(-1))).toEqual(["a", "c", "b"]);
    expect(byViews.articles[0]).toEqual({
      title: "2026-11-10 川口の記事", url: "https://freddiefujiwara.com/blog/a", published: "2026-11-10", tags: ["川口"], views: 123, completionPct: 12.2,
    });
    const newest = await tool("list_blog_articles").execute({ sort: "published", limit: 2 });
    expect(newest.articles.map((a) => a.url.slice(-1))).toEqual(["b", "a"]);
    const completion = await tool("list_blog_articles").execute({ sort: "completion" });
    expect(completion.articles.map((a) => a.url.slice(-1))).toEqual(["c", "a", "b"]);
    const ai = await tool("list_blog_articles").execute({ tag: " AI ", sort: "bogus" });
    expect(ai.total).toBe(2);
    expect(ai.articles[0].url.slice(-1)).toBe("c");
  });

  it("list_blog_articles waits for the article list", async () => {
    const loading = createSocialWebMcpTools({ state: loadedState() });
    expect(await loading[2].execute({})).toEqual({ error: "Blog data is still loading. Try again in a moment." });
    expect(await build({ blogFailed: true }).tool("list_blog_articles").execute({})).toEqual({ error: "Blog data could not be loaded." });
  });

  it("get_follower_history keeps one row per JST day, newest first", async () => {
    const result = await build().tool("get_follower_history").execute({ days: 5 });
    expect(result.days).toEqual([
      { date: "2026-11-23", total: 4010, instagram: 2000, youtube: null, threads: null, x: null },
      { date: "2026-11-22", total: 4000, instagram: 1990, youtube: null, threads: null, x: null },
    ]);
    expect((await build().tool("get_follower_history").execute({ days: 1 })).days).toHaveLength(1);
    expect((await build({ historyRows: null }).tool("get_follower_history").execute()).days).toEqual([]);
    expect(await build({ historySettled: false }).tool("get_follower_history").execute()).toEqual({
      error: "Follower history is still loading. Try again in a moment.",
    });
    expect(await build({ historyFailed: true }).tool("get_follower_history").execute()).toEqual({
      error: "Follower history could not be loaded.",
    });
  });

  it("every tool refuses before the dashboard loads or after sign-out", async () => {
    const notLoaded = build({ gaTotals: null });
    const signedOut = build({}, { isSignedIn: () => false });
    for (const { tools } of [notLoaded, signedOut]) {
      for (const t of tools) {
        expect(await t.execute({ platform: "instagram" })).toEqual({
          error: "The dashboard is not loaded. Sign in (or open a valid share link) first.",
        });
      }
    }
    const snsLoading = build({ detailSettled: false });
    expect((await snsLoading.tool("list_sns_posts").execute({ platform: "x" })).error).toMatch(/still loading/);
  });
});
