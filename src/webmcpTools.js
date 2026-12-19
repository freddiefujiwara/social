// WebMCP tools for the social dashboard: read-only views of what the
// overview, SNS and blog tabs already show, read from the dashboard's
// own loaded state (overviewState and the blog article list). The only
// network call a tool may cause is the same one-channel snapshot fetch
// the dashboard makes when a tab is first opened. Nothing here writes.
import {
  SNS_DETAIL_PLATFORMS,
  dailyLatestSeries,
  jstDateKey,
  snsTotalFollowers,
  sortMedia,
} from "./api.js";

const READ_ONLY = { readOnlyHint: true };
const UNTRUSTED_READ = { readOnlyHint: true, untrustedContentHint: true };
const NOT_LOADED_ERROR = "The dashboard is not loaded. Sign in (or open a valid share link) first.";
const SNS_LOADING_ERROR = "SNS data is still loading. Try again in a moment.";
const SNS_FAILED_ERROR = "SNS data could not be loaded.";
const MAX_TEXT = 200;
const BLOG_SORTS = ["views", "published", "completion"];
// The snapshot keys of each channel's post list.
const POST_LISTS = {
  instagram: "recent_media",
  youtube: "recent_videos",
  threads: "recent_posts",
  x: "recent_posts",
  tiktok: "recent_videos",
};

const isNum = (value) => typeof value === "number" && Number.isFinite(value);
const num = (value) => (isNum(value) ? value : null);

/** Integer in [min, max]; anything else falls back to the default. */
export function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, n));
}

/** Collapse whitespace and cut long text. */
export function trimText(value, max = MAX_TEXT) {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** One post / video row of any channel in one compact shape. */
function postRow(post) {
  return {
    text: trimText(post.caption ?? post.text ?? post.title),
    url: typeof (post.permalink ?? post.url) === "string" ? post.permalink ?? post.url : null,
    postedAt: post.posted_at ?? post.published_at ?? null,
    type: typeof post.type === "string" ? post.type : null,
    views: num(post.views),
    likes: num(post.likes),
    comments: num(post.comments ?? post.replies),
  };
}

function snsError(state) {
  if (!state.detailSettled) return SNS_LOADING_ERROR;
  if (state.detailFailed || !state.detail) return SNS_FAILED_ERROR;
  return "";
}

/**
 * Build the WebMCP tool list.
 * deps.state: the dashboard's overviewState.
 * deps.getBlogArticles(): the blog tab's article list (blogArticleList rows),
 *   or null until it has been built.
 * deps.ensurePlatformScope(platform): fetch one channel's full post list.
 * deps.isSignedIn(): whether an owner session or share link is active
 *   (after logout the loaded state stays in memory but must not be served).
 */
export function createSocialWebMcpTools({
  state,
  getBlogArticles = () => null,
  ensurePlatformScope = async () => {},
  isSignedIn = () => true,
}) {
  const notLoaded = () => !isSignedIn() || !state.gaTotals;
  return [
    {
      name: "get_social_overview",
      description:
        "Get the overview: follower counts per network (Instagram, Threads, YouTube, X, TikTok) and their total, the Instagram account's last-30-days views, reach, engaged accounts, follows and unfollows, and the blog's page views, users and sessions for the last 28 days (Google Analytics).",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ONLY,
      async execute() {
        if (notLoaded()) return { error: NOT_LOADED_ERROR };
        const detail = state.detail ?? {};
        const ig = detail.instagram ?? {};
        return {
          blogLast28Days: { ...state.gaTotals },
          sns: snsError(state)
            ? { error: snsError(state) }
            : {
                collectedAt: detail.collected_at ?? null,
                totalFollowers: snsTotalFollowers(detail),
                followers: {
                  instagram: num(ig.freddiefujiwara),
                  threads: num(detail.threads?.followers),
                  youtube: num(detail.youtube?.subscribers),
                  x: num(detail.x?.followers),
                  tiktok: num(detail.tiktok?.followers),
                },
                instagramLast30Days: {
                  posts: num(ig.media_count),
                  views: num(ig.views_30d),
                  reach: num(ig.reach_30d),
                  accountsEngaged: num(ig.accounts_engaged_30d),
                  follows: num(ig.follows_30d),
                  unfollows: num(ig.unfollows_30d),
                  nonFollowerPct: num(ig.non_follower_pct),
                },
              },
        };
      },
    },
    {
      name: "list_sns_posts",
      description:
        "List recent posts of one network (instagram, youtube, threads, x or tiktok) with text (caption or title, trimmed), link, post date, views, likes and comments, most viewed first.",
      inputSchema: {
        type: "object",
        properties: {
          platform: { type: "string", enum: SNS_DETAIL_PLATFORMS, description: "Which network." },
          limit: { type: "integer", description: "How many posts to return (default 10).", minimum: 1, maximum: 50, default: 10 },
        },
        required: ["platform"],
      },
      annotations: UNTRUSTED_READ,
      async execute(input = {}) {
        if (!SNS_DETAIL_PLATFORMS.includes(input.platform)) {
          return { error: `platform must be one of: ${SNS_DETAIL_PLATFORMS.join(", ")}` };
        }
        if (notLoaded()) return { error: NOT_LOADED_ERROR };
        if (snsError(state)) return { error: snsError(state) };
        const platform = input.platform;
        const limit = clampInt(input.limit, 10, 1, 50);
        // The overview holds only each channel's top 3; fetch the
        // channel's full list the way opening its tab does.
        if (!state.detailScopes[platform]) {
          await ensurePlatformScope(platform);
        }
        const rows = (state.detail?.[platform] ?? {})[POST_LISTS[platform]];
        const posts = sortMedia(Array.isArray(rows) ? rows : [], "views", "desc")
          .filter((post) => post && typeof post === "object")
          .slice(0, limit)
          .map(postRow);
        return {
          platform,
          fullListLoaded: Boolean(state.detailScopes[platform]),
          posts,
        };
      },
    },
    {
      name: "list_blog_articles",
      description:
        "List the blog articles viewed in the last 28 days with title, link, publish date, tags, page views and scroll completion rate (% of views that reached the end). Optionally filter by tag.",
      inputSchema: {
        type: "object",
        properties: {
          sort: { type: "string", enum: BLOG_SORTS, description: "Sort by views (default), published (newest first) or completion.", default: "views" },
          tag: { type: "string", maxLength: 50, description: "Only articles with this tag (exact match)." },
          limit: { type: "integer", description: "How many articles to return (default 20).", minimum: 1, maximum: 100, default: 20 },
        },
      },
      annotations: READ_ONLY,
      async execute(input = {}) {
        if (notLoaded()) return { error: NOT_LOADED_ERROR };
        if (state.blogFailed) return { error: "Blog data could not be loaded." };
        const articles = getBlogArticles();
        if (!Array.isArray(articles)) return { error: "Blog data is still loading. Try again in a moment." };
        const sort = BLOG_SORTS.includes(input.sort) ? input.sort : "views";
        const tag = typeof input.tag === "string" ? input.tag.trim() : "";
        const rows = articles.filter((article) => !tag || article.tags.includes(tag));
        const key = (article) => (sort === "published" ? article.published : article[sort]);
        const sorted = sortMedia(rows.map((article) => ({ ...article, __key: key(article) })), "__key", "desc");
        return {
          total: rows.length,
          articles: sorted.slice(0, clampInt(input.limit, 20, 1, 100)).map((article) => ({
            title: trimText(article.title),
            url: article.href,
            published: article.published,
            tags: article.tags,
            views: article.views,
            completionPct: article.completion,
          })),
        };
      },
    },
    {
      name: "get_follower_history",
      description:
        "Get daily follower counts (total, Instagram, YouTube, Threads, X) from the collection history, newest day first. Days are Japan time.",
      inputSchema: {
        type: "object",
        properties: {
          days: { type: "integer", description: "How many most recent days to return (default 30).", minimum: 1, maximum: 365, default: 30 },
        },
      },
      annotations: READ_ONLY,
      async execute(input = {}) {
        if (notLoaded()) return { error: NOT_LOADED_ERROR };
        if (!state.historySettled) return { error: "Follower history is still loading. Try again in a moment." };
        if (state.historyFailed) return { error: "Follower history could not be loaded." };
        const rows = (Array.isArray(state.historyRows) ? state.historyRows : [])
          .filter((row) => row && typeof row.collected_at === "string")
          .slice()
          .sort((a, b) => (a.collected_at < b.collected_at ? -1 : a.collected_at > b.collected_at ? 1 : 0))
          .map((row) => ({ date: jstDateKey(row.collected_at), row }));
        const daily = dailyLatestSeries(rows);
        const days = clampInt(input.days, 30, 1, 365);
        return {
          days: daily
            .slice(-days)
            .reverse()
            .map(({ date, row }) => ({
              date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
              total: num(row.total_followers),
              instagram: num(row.ig_followers),
              youtube: num(row.youtube_subscribers),
              threads: num(row.threads_followers),
              x: num(row.x_followers),
            })),
        };
      },
    },
  ];
}
