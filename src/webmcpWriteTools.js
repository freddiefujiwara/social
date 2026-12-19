// WebMCP write tools for the social dashboard: the temporary access link
// card (一時アクセスリンク), the only thing the signed-in screen changes
// on the server. Like the card, they are for the owner only: a share
// session never gets them. main.js registers them under the same guards
// as the read tools (hide-numbers mode, sign-in ended / changed /
// expired) and hands in its session state:
//
//   ownerSession()   the owner session in effect when it is still the
//                    one saved on this device and not expired:
//                    { token, isCurrent }, where isCurrent() holds while
//                    that same session (epoch, token, saved copy) is in
//                    effect and not expired. null otherwise.
//   isShareSession() whether the page is open on a share link.
//   shareAction(auth, action)  the request the card makes.
//   endRefusedSession()  what the page does with a session the bridge
//                    refused (the sign-in gate).
//   showIssued(token, expiresAt) / showRevoked()  update the card as
//                    the card's own buttons do.
//
// isCurrent() is checked right before the request (nothing is awaited
// between the check and the request) and again after the answer, before
// the card is changed or anything is returned.
import { isAuthFailureResponse } from "./api.js";
import { SESSION_CHANGED_ERROR } from "./webmcp.js";

export const OWNER_ONLY_ERROR =
  "Only the owner, signed in with Google on this device, can manage the access link (not a share-link session).";

const DESTRUCTIVE_WRITE = { readOnlyHint: false, destructiveHint: true };

async function ownerWrite(deps, action, what, onDone) {
  const owner = deps.ownerSession();
  if (!owner) {
    return { error: deps.isShareSession() ? OWNER_ONLY_ERROR : SESSION_CHANGED_ERROR };
  }
  if (!owner.isCurrent()) {
    return { error: SESSION_CHANGED_ERROR };
  }
  let result;
  try {
    result = await deps.shareAction({ sessionToken: owner.token }, action);
  } catch (error) {
    if (!owner.isCurrent()) {
      return { error: SESSION_CHANGED_ERROR };
    }
    return { error: `Could not ${what}: ${error?.message ?? "request failed"}` };
  }
  // Signed out, switched or expired while the request was out: the
  // answer belongs to an ended session, so the card is left alone.
  if (!owner.isCurrent()) {
    return { error: SESSION_CHANGED_ERROR };
  }
  if (isAuthFailureResponse(result)) {
    deps.endRefusedSession();
    return { error: SESSION_CHANGED_ERROR };
  }
  if (!result || result.ok !== true) {
    const reason = typeof result?.error === "string" && result.error ? result.error : "the bridge said no";
    return { error: `Could not ${what}: ${reason}` };
  }
  return onDone(result);
}

/** Build the WebMCP write tools from the page's session state. */
export function createSocialWebMcpWriteTools(deps) {
  return [
    {
      name: "issue_share_link",
      description:
        "Issue a new temporary access link that lets anyone who has it use this dashboard for one month without signing in (the 一時アクセスリンク card). Owner only. Issuing a new link turns off the previous link right away, and that cannot be undone. The link is not returned: it is shown in the card on the page, where the owner copies it.",
      inputSchema: { type: "object", properties: {} },
      annotations: DESTRUCTIVE_WRITE,
      async execute() {
        return ownerWrite(deps, "issue_share", "issue the access link", (result) => {
          if (typeof result.share_token !== "string" || !result.share_token) {
            return { error: "Could not issue the access link: no link came back." };
          }
          // The card gets the answer as its own button passes it.
          deps.showIssued(result.share_token, result.expires_at);
          const expiresAt = typeof result.expires_at === "string" ? result.expires_at : null;
          return {
            ok: true,
            expiresAt,
            note: "The link itself is not returned: it is shown in the 一時アクセスリンク card on the page. Any earlier link no longer works.",
          };
        });
      },
    },
    {
      name: "revoke_share_link",
      description:
        "Turn off the temporary access link right away, so nobody can open the dashboard with it any more. Owner only. This cannot be undone; a new link can be issued instead.",
      inputSchema: { type: "object", properties: {} },
      annotations: DESTRUCTIVE_WRITE,
      async execute() {
        return ownerWrite(deps, "revoke_share", "turn off the access link", () => {
          deps.showRevoked();
          return { ok: true, revoked: true };
        });
      },
    },
  ];
}
