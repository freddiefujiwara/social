import { describe, it, expect, vi } from "vitest";
import {
  OWNER_ONLY_ERROR,
  createSocialWebMcpWriteTools,
} from "../src/webmcpWriteTools.js";
import {
  HIDDEN_ERROR,
  SESSION_CHANGED_ERROR,
  withPrivacyGuard,
  withSessionGuard,
} from "../src/webmcp.js";

// The owner-only write tools (access link issue / revoke) with a fake
// page session: they never act for a share session, a signed-out page,
// or a session that ended, changed or expired before or during the
// request, and never return the link itself. No network.
const SECRET = "share-secret-token";

function page({ owner = true, share = false } = {}) {
  const state = { epoch: 1, owner, share, current: true, hidden: false };
  const deps = {
    ownerSession: vi.fn(() =>
      state.owner && !state.share
        ? { token: "owner-session", isCurrent: () => state.current }
        : null,
    ),
    isShareSession: () => state.share,
    shareAction: vi.fn(async () => ({ ok: true, share_token: SECRET, expires_at: "2099-01-01T00:00:00Z" })),
    endRefusedSession: vi.fn(),
    showIssued: vi.fn(),
    showRevoked: vi.fn(),
  };
  // As main.js registers them.
  const tools = withSessionGuard(
    withPrivacyGuard(createSocialWebMcpWriteTools(deps), () => state.hidden),
    () => (state.owner || state.share ? String(state.epoch) : ""),
  );
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  return {
    state,
    deps,
    issue: () => byName.get("issue_share_link").execute({}),
    revoke: () => byName.get("revoke_share_link").execute({}),
  };
}

function held() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("social WebMCP write tools", () => {
  it("marks both tools as writes that cannot be undone", () => {
    for (const tool of createSocialWebMcpWriteTools({})) {
      expect(tool.annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
      expect(tool.description).toMatch(/cannot be undone/);
    }
  });

  it("does nothing when not signed in", async () => {
    const p = page({ owner: false });
    expect(await p.issue()).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(await p.revoke()).toEqual({ error: SESSION_CHANGED_ERROR });
    // Also without the session guard in front.
    const bare = createSocialWebMcpWriteTools(p.deps);
    expect(await bare[0].execute({})).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.shareAction).not.toHaveBeenCalled();
  });

  it("does nothing for a share session", async () => {
    const p = page({ owner: false, share: true });
    expect(await p.issue()).toEqual({ error: OWNER_ONLY_ERROR });
    expect(await p.revoke()).toEqual({ error: OWNER_ONLY_ERROR });
    expect(p.deps.shareAction).not.toHaveBeenCalled();
  });

  it("stays silent in hide-numbers mode", async () => {
    const p = page();
    p.state.hidden = true;
    expect(await p.issue()).toEqual({ error: HIDDEN_ERROR });
    expect(await p.revoke()).toEqual({ error: HIDDEN_ERROR });
    expect(p.deps.shareAction).not.toHaveBeenCalled();
  });

  it("does not answer when hide-numbers mode is turned on during the call", async () => {
    const p = page();
    const answer = held();
    p.deps.shareAction.mockReturnValueOnce(answer.promise);
    const pending = p.issue();
    p.state.hidden = true;
    answer.resolve({ ok: true, share_token: SECRET });
    expect(await pending).toEqual({ error: HIDDEN_ERROR });
  });

  it("sends nothing when the session is no longer current right before the request", async () => {
    const p = page();
    p.deps.ownerSession.mockReturnValueOnce({ token: "owner-session", isCurrent: () => false });
    expect(await p.issue()).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.shareAction).not.toHaveBeenCalled();
  });

  it("issues a link as the owner, shows it on the card and never returns it", async () => {
    const p = page();
    const result = await p.issue();
    expect(result).toMatchObject({ ok: true, expiresAt: "2099-01-01T00:00:00Z" });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain("owner-session");
    expect(p.deps.shareAction).toHaveBeenCalledWith({ sessionToken: "owner-session" }, "issue_share");
    expect(p.deps.showIssued).toHaveBeenCalledWith(SECRET, "2099-01-01T00:00:00Z");
  });

  it("answers null when the bridge gives no expiry", async () => {
    const p = page();
    p.deps.shareAction.mockResolvedValueOnce({ ok: true, share_token: SECRET });
    expect((await p.issue()).expiresAt).toBeNull();
    expect(p.deps.showIssued).toHaveBeenCalledWith(SECRET, undefined);
  });

  it("reports an answer without a link", async () => {
    const p = page();
    p.deps.shareAction.mockResolvedValueOnce({ ok: true });
    expect(await p.issue()).toEqual({ error: "Could not issue the access link: no link came back." });
    expect(p.deps.showIssued).not.toHaveBeenCalled();
  });

  it("turns the link off as the owner and updates the card", async () => {
    const p = page();
    p.deps.shareAction.mockResolvedValueOnce({ ok: true });
    expect(await p.revoke()).toEqual({ ok: true, revoked: true });
    expect(p.deps.shareAction).toHaveBeenCalledWith({ sessionToken: "owner-session" }, "revoke_share");
    expect(p.deps.showRevoked).toHaveBeenCalledTimes(1);
  });

  it("drops the answer when the session ends during the request", async () => {
    const p = page();
    const answer = held();
    p.deps.shareAction.mockReturnValueOnce(answer.promise);
    const pending = p.issue();
    p.state.current = false;
    p.state.epoch += 1;
    answer.resolve({ ok: true, share_token: SECRET });
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.showIssued).not.toHaveBeenCalled();
  });

  it("drops the answer even when only the session's own check says it changed", async () => {
    // e.g. another tab replaced the saved session, or it expired, while
    // the page's epoch stayed the same.
    const p = page();
    const answer = held();
    p.deps.shareAction.mockReturnValueOnce(answer.promise);
    const pending = p.revoke();
    p.state.current = false;
    answer.resolve({ ok: true });
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.showRevoked).not.toHaveBeenCalled();
  });

  it("does not end a newer session when an old request is refused", async () => {
    const p = page();
    const answer = held();
    p.deps.shareAction.mockReturnValueOnce(answer.promise);
    const pending = p.issue();
    p.state.current = false;
    answer.resolve({ ok: false, status: 401, error: "session expired or invalid" });
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.endRefusedSession).not.toHaveBeenCalled();
  });

  it("ends the session when the bridge refuses it (e.g. its expiry was unknown)", async () => {
    const p = page();
    p.deps.shareAction.mockResolvedValueOnce({ ok: false, status: 401, error: "session expired or invalid" });
    p.deps.endRefusedSession.mockImplementation(() => {
      p.state.owner = false;
      p.state.epoch += 1;
    });
    expect(await p.issue()).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(p.deps.endRefusedSession).toHaveBeenCalledTimes(1);
    expect(p.deps.showIssued).not.toHaveBeenCalled();
  });

  it("reports a bridge error without touching the card", async () => {
    const p = page();
    p.deps.shareAction.mockResolvedValueOnce({ ok: false, error: "quota" });
    expect(await p.issue()).toEqual({ error: "Could not issue the access link: quota" });
    p.deps.shareAction.mockResolvedValueOnce(null);
    expect(await p.revoke()).toEqual({ error: "Could not turn off the access link: the bridge said no" });
    expect(p.deps.showIssued).not.toHaveBeenCalled();
    expect(p.deps.showRevoked).not.toHaveBeenCalled();
  });

  it("reports a network failure", async () => {
    const p = page();
    p.deps.shareAction.mockRejectedValueOnce(new Error("Failed to fetch"));
    expect(await p.issue()).toEqual({ error: "Could not issue the access link: Failed to fetch" });
    p.deps.shareAction.mockRejectedValueOnce(undefined);
    expect(await p.revoke()).toEqual({ error: "Could not turn off the access link: request failed" });
  });

  it("answers that the session changed when a request fails after the session ended", async () => {
    const p = page();
    const answer = held();
    p.deps.shareAction.mockReturnValueOnce(answer.promise);
    const pending = p.revoke();
    p.state.current = false;
    answer.reject(new Error("Failed to fetch"));
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });
  });
});
