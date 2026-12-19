import { describe, expect, it } from "vitest";
import {
  ID_TOKEN_STORAGE_KEY,
  SESSION_TOKEN_STORAGE_KEY,
  SHARE_TOKEN_STORAGE_KEY,
  bootEntry,
  clearSavedIdToken,
  clearSavedSessionToken,
  clearSavedShareToken,
  loadSavedSession,
  loadSavedSessionToken,
  loadSavedShare,
  loadSavedShareToken,
  saveSession,
  saveSessionToken,
  saveShare,
  saveShareToken,
  sessionKey,
} from "../src/session.js";

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    map,
  };
}

describe("sessionKey", () => {
  it("uses the bare key in production builds", () => {
    expect(sessionKey(SESSION_TOKEN_STORAGE_KEY, false)).toBe("ga-session-token");
    expect(sessionKey(SHARE_TOKEN_STORAGE_KEY, false)).toBe("ga-share-token");
  });

  it("suffixes the key with :staging in staging builds", () => {
    expect(sessionKey(SESSION_TOKEN_STORAGE_KEY, true)).toBe(
      "ga-session-token:staging",
    );
    expect(sessionKey(SHARE_TOKEN_STORAGE_KEY, true)).toBe(
      "ga-share-token:staging",
    );
  });
});

describe("saved session token", () => {
  it("round-trips through storage", () => {
    const storage = fakeStorage();
    saveSessionToken("tok-1", storage, false);
    expect(storage.map.get("ga-session-token")).toBe("tok-1");
    expect(loadSavedSessionToken(storage, false)).toBe("tok-1");
  });

  it("returns an empty string when nothing is saved", () => {
    expect(loadSavedSessionToken(fakeStorage(), false)).toBe("");
  });

  it("clears the saved token", () => {
    const storage = fakeStorage();
    saveSessionToken("tok-1", storage, false);
    clearSavedSessionToken(storage, false);
    expect(loadSavedSessionToken(storage, false)).toBe("");
    expect(storage.map.has("ga-session-token")).toBe(false);
  });

  it("keeps staging and production tokens apart", () => {
    const storage = fakeStorage();
    saveSessionToken("prod-tok", storage, false);
    saveSessionToken("staging-tok", storage, true);
    expect(loadSavedSessionToken(storage, false)).toBe("prod-tok");
    expect(loadSavedSessionToken(storage, true)).toBe("staging-tok");
    clearSavedSessionToken(storage, true);
    expect(loadSavedSessionToken(storage, true)).toBe("");
    expect(loadSavedSessionToken(storage, false)).toBe("prod-tok");
  });

  it("clearSavedIdToken removes the legacy saved ID token", () => {
    const storage = fakeStorage();
    storage.setItem("ga-google-id-token", "legacy-tok");
    clearSavedIdToken(storage, false);
    expect(storage.map.has("ga-google-id-token")).toBe(false);
  });
});

describe("saved share token", () => {
  it("round-trips through storage", () => {
    const storage = fakeStorage();
    saveShareToken("share-1", storage, false);
    expect(storage.map.get("ga-share-token")).toBe("share-1");
    expect(loadSavedShareToken(storage, false)).toBe("share-1");
  });

  it("returns an empty string when nothing is saved", () => {
    expect(loadSavedShareToken(fakeStorage(), false)).toBe("");
  });

  it("clears the saved token", () => {
    const storage = fakeStorage();
    saveShareToken("share-1", storage, false);
    clearSavedShareToken(storage, false);
    expect(loadSavedShareToken(storage, false)).toBe("");
    expect(storage.map.has("ga-share-token")).toBe(false);
  });

  it("keeps staging and production tokens apart", () => {
    const storage = fakeStorage();
    saveShareToken("prod-share", storage, false);
    saveShareToken("staging-share", storage, true);
    expect(loadSavedShareToken(storage, false)).toBe("prod-share");
    expect(loadSavedShareToken(storage, true)).toBe("staging-share");
    clearSavedShareToken(storage, false);
    expect(loadSavedShareToken(storage, false)).toBe("");
    expect(loadSavedShareToken(storage, true)).toBe("staging-share");
  });
});

describe("unavailable storage", () => {
  const throwing = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  };

  it("loads as empty and never throws on save or clear", () => {
    expect(loadSavedSessionToken(throwing, false)).toBe("");
    expect(loadSavedShareToken(throwing, false)).toBe("");
    expect(() => saveSessionToken("t", throwing, false)).not.toThrow();
    expect(() => saveShareToken("t", throwing, false)).not.toThrow();
    expect(() => clearSavedSessionToken(throwing, false)).not.toThrow();
    expect(() => clearSavedIdToken(throwing, false)).not.toThrow();
    expect(() => clearSavedShareToken(throwing, false)).not.toThrow();
  });

  it("tolerates a missing storage object", () => {
    expect(loadSavedSessionToken(null, false)).toBe("");
    expect(loadSavedShareToken(undefined, false)).toBe("");
    expect(() => saveSessionToken("t", null, false)).not.toThrow();
    expect(() => saveShareToken("t", undefined, false)).not.toThrow();
  });
});

describe("bootEntry", () => {
  it("prefers a share link opened just now over everything", () => {
    expect(
      bootEntry({
        hashToken: "hash-tok",
        savedSessionToken: "session-tok",
        savedShareToken: "share-tok",
      }),
    ).toEqual({ kind: "share", token: "hash-tok", fromHash: true, expiresAt: null });
  });

  it("restores the saved owner session next", () => {
    expect(
      bootEntry({ savedSessionToken: "session-tok", savedShareToken: "share-tok" }),
    ).toEqual({ kind: "session", token: "session-tok", expiresAt: null });
  });

  it("falls back to the saved share copy", () => {
    expect(bootEntry({ savedShareToken: "share-tok" })).toEqual({
      kind: "share",
      token: "share-tok",
      fromHash: false,
      expiresAt: null,
    });
  });

  it("carries the end time saved with the restored entry", () => {
    expect(
      bootEntry({
        savedSessionToken: "session-tok",
        savedSessionExpiresAt: "2027-01-01T00:00:00Z",
        savedShareToken: "share-tok",
        savedShareExpiresAt: "2026-12-20T00:00:00Z",
      }),
    ).toEqual({ kind: "session", token: "session-tok", expiresAt: "2027-01-01T00:00:00Z" });
    expect(
      bootEntry({ savedShareToken: "share-tok", savedShareExpiresAt: "2026-12-20T00:00:00Z" }),
    ).toEqual({ kind: "share", token: "share-tok", fromHash: false, expiresAt: "2026-12-20T00:00:00Z" });
  });

  it("keeps the saved end time when the link in the address is the saved one (a reload)", () => {
    expect(
      bootEntry({
        hashToken: "share-tok",
        savedShareToken: "share-tok",
        savedShareExpiresAt: "2026-12-20T00:00:00Z",
      }),
    ).toEqual({ kind: "share", token: "share-tok", fromHash: true, expiresAt: "2026-12-20T00:00:00Z" });
    expect(
      bootEntry({ hashToken: "share-tok", savedShareToken: "share-tok" }),
    ).toEqual({ kind: "share", token: "share-tok", fromHash: true, expiresAt: null });
  });

  it("never gives a different link the saved link's end time", () => {
    for (const hashToken of ["share-tok2", "share-to", "SHARE-TOK", " share-tok"]) {
      expect(
        bootEntry({
          hashToken,
          savedShareToken: "share-tok",
          savedShareExpiresAt: "2026-12-20T00:00:00Z",
        }),
      ).toEqual({ kind: "share", token: hashToken, fromHash: true, expiresAt: null });
    }
  });

  it("reports no entry when nothing is saved", () => {
    expect(bootEntry()).toEqual({ kind: "none" });
    expect(bootEntry({})).toEqual({ kind: "none" });
    expect(
      bootEntry({ hashToken: "", savedSessionToken: "", savedShareToken: "" }),
    ).toEqual({ kind: "none" });
  });
});

describe("saved end times", () => {
  it("restores an owner session together with the end time saved with it", () => {
    const storage = fakeStorage();
    saveSession("tok-1", "2027-01-01T00:00:00Z", storage, false);
    expect(loadSavedSession(storage, false)).toEqual({
      token: "tok-1",
      expiresAt: "2027-01-01T00:00:00Z",
    });
    clearSavedSessionToken(storage, false);
    expect(loadSavedSession(storage, false)).toEqual({ token: "", expiresAt: null });
  });

  it("reads a token saved without an end time (an older build's) as unknown", () => {
    const storage = fakeStorage();
    storage.setItem("ga-session-token", "legacy-tok");
    expect(loadSavedSession(storage, false)).toEqual({ token: "legacy-tok", expiresAt: null });
    saveSessionToken("tok-2", storage, false);
    expect(loadSavedSession(storage, false).expiresAt).toBeNull();
  });

  it("never pairs an end time with another token", () => {
    const storage = fakeStorage();
    saveSession("tok-1", "2027-01-01T00:00:00Z", storage, false);
    // An older build writes a new token over it and leaves the end time.
    storage.setItem("ga-session-token", "tok-2");
    expect(loadSavedSession(storage, false)).toEqual({ token: "tok-2", expiresAt: null });
    storage.setItem("ga-session-expires-at", "{not json");
    expect(loadSavedSession(storage, false).expiresAt).toBeNull();
  });

  it("restores a share link together with its end time, per environment", () => {
    const storage = fakeStorage();
    saveShare("share-1", "2026-12-20T00:00:00Z", storage, false);
    saveShare("share-s", "2026-12-21T00:00:00Z", storage, true);
    expect(loadSavedShare(storage, false)).toEqual({
      token: "share-1",
      expiresAt: "2026-12-20T00:00:00Z",
    });
    expect(loadSavedShare(storage, true).expiresAt).toBe("2026-12-21T00:00:00Z");
    saveShareToken("share-1", storage, false);
    expect(loadSavedShare(storage, false).expiresAt).toBeNull();
    clearSavedShareToken(storage, false);
    expect(loadSavedShare(storage, false)).toEqual({ token: "", expiresAt: null });
  });
});
