# social

A private dashboard for [freddiefujiwara.com](https://freddiefujiwara.com/social/). It shows Google Analytics 4 (GA4) data from social-gas.

## What you can see

- Total page views, users, and sessions for the last 28 days.
- A chart of page views by day.
- The top 10 pages.
- The top 8 traffic channels.

## Sign-in and sharing

This app uses the same sign-in setup as health, asset, and tweet.

- Sign in with an allowed Google account to see the data and create a temporary share link.
- A share link (`#share=...`) lets someone open the dashboard without signing in. It lasts 30 days. Creating a new link disables the old one.
- As in asset, the app saves the Google ID token in localStorage (`ga-google-id-token`) and a copy of the share token in sessionStorage (`ga-share-token`). It reads them again on your next visit. Staging runs on the same origin, so it adds `:staging` to these keys to keep staging and production separate.
- Only social-gas checks whether an account is allowed. The browser does not check the list of allowed email addresses.

## WebMCP tools for AI agents

The dashboard registers [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tools, so an AI agent in the browser can read the numbers without clicking through the tabs. They read what the dashboard has already loaded with the same sign-in or share link, and they stop answering after sign-out.

Read tools never change anything:

- `get_social_overview`: follower counts per network and their total, the Instagram account's last-30-days figures, and the blog's GA totals for the last 28 days.
- `list_sns_posts`: one network's recent posts with text, link, date, views, likes and comments, most viewed first (`platform`, `limit`). It loads the network's full list the same way opening its tab does.
- `list_blog_articles`: blog articles with views, tags, publish date and scroll completion (`sort`, `tag`, `limit`).
- `get_follower_history`: daily follower counts, newest day first (`days`).

Write tools do what the 一時アクセスリンク card does. Like the card, they work only for the owner signed in with Google on this device, never for a share-link session. Nothing is posted to any social network.

- `issue_share_link`: issues a new one-month access link. The previous link stops working at once. The tool does not return the link; it appears on the card, where the owner copies it.
- `revoke_share_link`: turns the access link off at once.

Both cannot be undone, so they are marked `destructiveHint`. Right before the request, a tool checks that the owner session is still in effect (same session epoch and token), is still the one saved on this device, and has not expired; after the answer it checks again before changing the card or answering. If the session ended, changed or expired, the tool answers with an error and the card is not changed. When the session's end time is not known, the bridge checks the session with the request itself, and a refusal signs the page out.

WebMCP is a Chrome origin trial: the tools work only with the Chrome flag on or with an origin-trial token, and other browsers ignore them. Code: `src/webmcp.js` (helper), `src/webmcpTools.js` (read tools) and `src/webmcpWriteTools.js` (write tools).

While the page's hide-numbers mode is on, every tool answers with an error instead of the data. A share-link view, which shows the numbers, does not count as hidden.

The tools also answer with an error once the sign-in or share link has ended: after sign-out, when a share link's end time passes, or when the bridge refuses a saved sign-in. The page then clears what it loaded and shows the sign-in or expired screen, and a load that was still running for the old session is dropped, so a later sign-in never sees the earlier session's numbers.

The sign-in and the share link are saved together with their end time and restored with it. A saved sign-in from before this change has no end time; for such a sign-in (or any whose end time is unknown) a tool does not answer from the loaded page but asks the bridge again and answers only from that fresh reply, and a refusal signs the page out.

## Develop and deploy

- `npm test` runs the Vitest unit tests.
- `npm run build` builds production to `dist`. It uses `/social/` and connects to the production social-gas.
- `npm run build:staging` builds staging to `dist-staging`. It uses `/social/staging/`. Set `VITE_GAS_ENDPOINT` to social-gas-staging and `VITE_STAGING=1` to show the staging banner.
- A pull request deploys only to staging. The unit tests and end-to-end check (`e2e/staging.check.js`, `APP=ga`) must pass. Merging into `main` deploys to production.
