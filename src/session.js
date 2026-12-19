// Persistence for the sign-in session, mirroring the asset app so a
// reload no longer drops the visitor back at the sign-in gate:
//   - at sign-in the Google ID token is exchanged for a 30-day owner
//     session token, and that session token is what gets saved in
//     localStorage and read back at boot (the raw ID token expires
//     after about an hour and is never stored; a legacy saved copy
//     is cleared at boot);
//   - the share token keeps a copy in sessionStorage, so reopening
//     the app without the #share= fragment restores the session.
//
// Production and staging are served from the same origin (paths
// /social/ and /social/staging/) and therefore share localStorage. Staging
// builds use ":staging"-suffixed keys — the convention the blog
// introduced for its list cache — so the two environments can never
// read or clear each other's saved session.
import { isStagingBuild } from "./staging-banner.js";

export const ID_TOKEN_STORAGE_KEY = "ga-google-id-token";
export const SESSION_TOKEN_STORAGE_KEY = "ga-session-token";
export const SHARE_TOKEN_STORAGE_KEY = "ga-share-token";
// Each saved token's end time sits beside it, as { token, expiresAt }
// JSON, and is believed only for that same token: a token saved by
// an older build (which kept no end time) or written over by one
// reads back with an unknown end, never with another token's.
export const SESSION_EXPIRY_STORAGE_KEY = "ga-session-expires-at";
export const SHARE_EXPIRY_STORAGE_KEY = "ga-share-expires-at";

/** The storage key for this build; staging gets a ":staging" suffix. */
export function sessionKey(baseKey, staging = isStagingBuild()) {
  return staging ? `${baseKey}:staging` : baseKey;
}

function readToken(storage, key) {
  try {
    return storage?.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeToken(storage, key, token) {
  try {
    if (token) {
      storage?.setItem(key, token);
    } else {
      storage?.removeItem(key);
    }
  } catch {
    // Storage may be unavailable (private browsing, blocked
    // cookies); the session then stays in memory only, as before.
  }
}

function writeExpiry(storage, key, token, expiresAt) {
  writeToken(
    storage,
    key,
    token && typeof expiresAt === "string" && expiresAt
      ? JSON.stringify({ token, expiresAt })
      : "",
  );
}

function readExpiry(storage, key, token) {
  if (!token) {
    return null;
  }
  try {
    const record = JSON.parse(readToken(storage, key) || "null");
    return record &&
      record.token === token &&
      typeof record.expiresAt === "string" &&
      record.expiresAt
      ? record.expiresAt
      : null;
  } catch {
    return null;
  }
}

/** The saved owner session with its end time (null when unknown). */
export function loadSavedSession(
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  const token = loadSavedSessionToken(storage, staging);
  return {
    token,
    expiresAt: readExpiry(storage, sessionKey(SESSION_EXPIRY_STORAGE_KEY, staging), token),
  };
}

/** Saves the owner session together with its end time (null: unknown). */
export function saveSession(
  token,
  expiresAt,
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  writeToken(storage, sessionKey(SESSION_TOKEN_STORAGE_KEY, staging), token);
  writeExpiry(storage, sessionKey(SESSION_EXPIRY_STORAGE_KEY, staging), token, expiresAt);
}

export function loadSavedSessionToken(
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  return readToken(storage, sessionKey(SESSION_TOKEN_STORAGE_KEY, staging));
}

// Saves the token with an unknown end time.
export function saveSessionToken(
  token,
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  saveSession(token, null, storage, staging);
}

export function clearSavedSessionToken(
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  saveSession("", null, storage, staging);
}

export function clearSavedIdToken(
  storage = globalThis.localStorage,
  staging = isStagingBuild(),
) {
  writeToken(storage, sessionKey(ID_TOKEN_STORAGE_KEY, staging), "");
}

export function loadSavedShareToken(
  storage = globalThis.sessionStorage,
  staging = isStagingBuild(),
) {
  return readToken(storage, sessionKey(SHARE_TOKEN_STORAGE_KEY, staging));
}

/** The saved share link with its end time (null when unknown). */
export function loadSavedShare(
  storage = globalThis.sessionStorage,
  staging = isStagingBuild(),
) {
  const token = loadSavedShareToken(storage, staging);
  return {
    token,
    expiresAt: readExpiry(storage, sessionKey(SHARE_EXPIRY_STORAGE_KEY, staging), token),
  };
}

/** Saves the share link together with its end time (null: unknown). */
export function saveShare(
  token,
  expiresAt,
  storage = globalThis.sessionStorage,
  staging = isStagingBuild(),
) {
  writeToken(storage, sessionKey(SHARE_TOKEN_STORAGE_KEY, staging), token);
  writeExpiry(storage, sessionKey(SHARE_EXPIRY_STORAGE_KEY, staging), token, expiresAt);
}

// Saves the token with an unknown end time.
export function saveShareToken(
  token,
  storage = globalThis.sessionStorage,
  staging = isStagingBuild(),
) {
  saveShare(token, null, storage, staging);
}

export function clearSavedShareToken(
  storage = globalThis.sessionStorage,
  staging = isStagingBuild(),
) {
  saveShare("", null, storage, staging);
}

/**
 * Decide how boot should try to enter, strongest signal first: a
 * share link opened just now, then the saved owner session, then
 * the sessionStorage copy of an earlier share link. A saved entry
 * carries the end time saved with it (null when unknown); a link
 * opened just now has none yet, unless it is the saved link itself
 * (a reload), which keeps the saved end time. Returns one of
 *   { kind: "share", token, fromHash: true, expiresAt }
 *   { kind: "session", token, expiresAt }
 *   { kind: "share", token, fromHash: false, expiresAt }
 *   { kind: "none" }
 */
export function bootEntry({
  hashToken = "",
  savedSessionToken = "",
  savedSessionExpiresAt = null,
  savedShareToken = "",
  savedShareExpiresAt = null,
} = {}) {
  if (hashToken) {
    // Reloading the page on the same link (the fragment still in the
    // address) is not a new link: when the token in the fragment is
    // exactly the saved one, it keeps the end time saved with it.
    // Any other link starts with an unknown end time.
    const expiresAt =
      savedShareToken && hashToken === savedShareToken
        ? savedShareExpiresAt ?? null
        : null;
    return { kind: "share", token: hashToken, fromHash: true, expiresAt };
  }
  if (savedSessionToken) {
    return { kind: "session", token: savedSessionToken, expiresAt: savedSessionExpiresAt ?? null };
  }
  if (savedShareToken) {
    return { kind: "share", token: savedShareToken, fromHash: false, expiresAt: savedShareExpiresAt ?? null };
  }
  return { kind: "none" };
}
