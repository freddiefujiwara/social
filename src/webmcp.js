// WebMCP: let AI agents in the browser call this page's features as tools,
// instead of clicking through the screen.
//
// The API is still an origin trial in Chrome and keeps changing
// (https://developer.chrome.com/docs/ai/webmcp/updates). This helper:
// - uses document.modelContext (Chrome 150+) and falls back to
//   navigator.modelContext (older builds),
// - does nothing at all when neither exists, so normal browsers are unaffected,
// - unregisters through an AbortSignal (unregisterTool() was removed in Chrome 148).

export function getModelContext(scope = globalThis) {
  const fromDocument = scope && scope.document && scope.document.modelContext;
  const fromNavigator = scope && scope.navigator && scope.navigator.modelContext;
  const modelContext = fromDocument || fromNavigator;
  return modelContext && typeof modelContext.registerTool === 'function' ? modelContext : null;
}

export function registerWebMcpTools(tools, { scope = globalThis, signal } = {}) {
  const modelContext = getModelContext(scope);
  if (!modelContext) return null;
  const controller = new AbortController();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  for (const tool of tools) {
    try {
      const pending = modelContext.registerTool(tool, { signal: controller.signal });
      if (pending && typeof pending.catch === 'function') {
        pending.catch((error) => console.warn('[webmcp] could not register', tool.name, error));
      }
    } catch (error) {
      console.warn('[webmcp] could not register', tool.name, error);
    }
  }
  return controller;
}

// When the page's "hide numbers" (privacy) mode is on, the tools answer
// with an error instead of the data, so an agent sees no more than the
// screen shows. isHidden is checked on every call, so turning the mode
// off on the page makes the tools answer again without re-registering.
export const HIDDEN_ERROR =
  'Numbers are hidden because the page is in hide-numbers mode. Turn it off on the page to let tools read them.';

export function withPrivacyGuard(tools, isHidden) {
  return tools.map((tool) => ({
    ...tool,
    execute: async (input, options) => {
      if (isHidden()) return { error: HIDDEN_ERROR };
      const result = await tool.execute(input, options);
      // The mode can be switched on while the data is being fetched.
      if (isHidden()) return { error: HIDDEN_ERROR };
      return result;
    },
  }));
}

// The answer is dropped if the sign-in changed while a tool was running
// (sign-out, another account, an expired or revoked session), so a result
// fetched for one session is never handed out after it ends.
// isExpired (optional) reports a session whose expiry has passed while its
// key is still the same (a share link past its end time): it is checked
// before the call and again right before the result is returned.
export const SESSION_CHANGED_ERROR =
  'Not signed in, or the sign-in changed while the tool was running. Sign in on the page and try again.';
export const SESSION_EXPIRED_ERROR =
  'The sign-in or share link has expired. Sign in again (or open a new share link) on the page and try again.';

export function withSessionGuard(tools, getSessionKey, { isExpired = () => false } = {}) {
  return tools.map((tool) => ({
    ...tool,
    execute: async (input, options) => {
      if (isExpired()) return { error: SESSION_EXPIRED_ERROR };
      const before = getSessionKey();
      if (!before) return { error: SESSION_CHANGED_ERROR };
      const result = await tool.execute(input, options);
      if (isExpired()) return { error: SESSION_EXPIRED_ERROR };
      if (getSessionKey() !== before) return { error: SESSION_CHANGED_ERROR };
      return result;
    },
  }));
}
