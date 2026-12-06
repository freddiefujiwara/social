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

## Develop and deploy

- `npm test` runs the Vitest unit tests.
- `npm run build` builds production to `dist`. It uses `/social/` and connects to the production social-gas.
- `npm run build:staging` builds staging to `dist-staging`. It uses `/social/staging/`. Set `VITE_GAS_ENDPOINT` to social-gas-staging and `VITE_STAGING=1` to show the staging banner.
- A pull request deploys only to staging. The unit tests and end-to-end check (`e2e/staging.check.js`, `APP=ga`) must pass. Merging into `main` deploys to production.
