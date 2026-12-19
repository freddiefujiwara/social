import { describe, expect, it, vi } from "vitest";
import { HIDDEN_ERROR, getModelContext, registerWebMcpTools, withPrivacyGuard, SESSION_CHANGED_ERROR, SESSION_EXPIRED_ERROR, withSessionGuard } from "../src/webmcp.js";

function fakeModelContext() {
  const calls = [];
  return {
    calls,
    registerTool: vi.fn((tool, options) => {
      calls.push({ tool, options });
    }),
  };
}

const tools = [
  { name: "a", execute: async () => ({}) },
  { name: "b", execute: async () => ({}) },
];

describe("webmcp helper", () => {
  it("does nothing when the browser has no modelContext", () => {
    expect(getModelContext({ document: {}, navigator: {} })).toBeNull();
    expect(getModelContext(undefined)).toBeNull();
    expect(registerWebMcpTools(tools, { scope: { document: {}, navigator: {} } })).toBeNull();
  });

  it("ignores a modelContext without registerTool", () => {
    expect(getModelContext({ document: { modelContext: {} } })).toBeNull();
  });

  it("prefers document.modelContext over navigator.modelContext", () => {
    const fromDocument = fakeModelContext();
    const fromNavigator = fakeModelContext();
    const scope = { document: { modelContext: fromDocument }, navigator: { modelContext: fromNavigator } };
    expect(getModelContext(scope)).toBe(fromDocument);
    registerWebMcpTools(tools, { scope });
    expect(fromDocument.registerTool).toHaveBeenCalledTimes(2);
    expect(fromNavigator.registerTool).not.toHaveBeenCalled();
  });

  it("falls back to navigator.modelContext", () => {
    const fromNavigator = fakeModelContext();
    expect(getModelContext({ document: {}, navigator: { modelContext: fromNavigator } })).toBe(fromNavigator);
  });

  it("registers every tool with one abort signal", () => {
    const mc = fakeModelContext();
    const controller = registerWebMcpTools(tools, { scope: { document: { modelContext: mc } } });
    expect(mc.calls.map((call) => call.tool.name)).toEqual(["a", "b"]);
    expect(mc.calls[0].options.signal).toBe(controller.signal);
    expect(controller.signal.aborted).toBe(false);
    controller.abort();
    expect(mc.calls[1].options.signal.aborted).toBe(true);
  });

  it("aborts when the caller's signal aborts (or already has)", () => {
    const mc = fakeModelContext();
    const outer = new AbortController();
    const controller = registerWebMcpTools(tools, { scope: { document: { modelContext: mc } }, signal: outer.signal });
    expect(controller.signal.aborted).toBe(false);
    outer.abort();
    expect(controller.signal.aborted).toBe(true);

    const already = new AbortController();
    already.abort();
    const second = registerWebMcpTools(tools, { scope: { document: { modelContext: mc } }, signal: already.signal });
    expect(second.signal.aborted).toBe(true);
  });

  it("keeps going when one registration throws or rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mc = {
      registerTool: vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error("bad");
        })
        .mockImplementationOnce(() => Promise.reject(new Error("later"))),
    };
    registerWebMcpTools(tools, { scope: { document: { modelContext: mc } } });
    await Promise.resolve();
    await Promise.resolve();
    expect(mc.registerTool).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("withPrivacyGuard", () => {
  it("returns the hidden error while hidden and the data once shown again", async () => {
    let hidden = true;
    const execute = vi.fn(async (input) => ({ value: input.n }));
    const [guarded] = withPrivacyGuard([{ name: "t", description: "d", execute }], () => hidden);
    expect(guarded.name).toBe("t");
    expect(guarded.description).toBe("d");
    expect(await guarded.execute({ n: 1 })).toEqual({ error: HIDDEN_ERROR });
    expect(execute).not.toHaveBeenCalled();
    hidden = false;
    const options = { signal: new AbortController().signal };
    expect(await guarded.execute({ n: 2 }, options)).toEqual({ value: 2 });
    expect(execute).toHaveBeenCalledWith({ n: 2 }, options);
  });
});

describe("withPrivacyGuard while a call is in flight", () => {
  it("drops the result when hide-numbers is switched on during the call", async () => {
    let hidden = false;
    let release;
    const execute = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ value: 1 });
        }),
    );
    const [guarded] = withPrivacyGuard([{ name: "t", execute }], () => hidden);
    const pending = guarded.execute({});
    hidden = true;
    release();
    expect(await pending).toEqual({ error: HIDDEN_ERROR });
  });
});

describe("withSessionGuard", () => {
  it("refuses when signed out and drops a result fetched for an ended session", async () => {
    let key = "";
    let release;
    const execute = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ value: 1 });
        }),
    );
    const [guarded] = withSessionGuard([{ name: "t", description: "d", execute }], () => key);
    expect(guarded.description).toBe("d");
    expect(await guarded.execute({})).toEqual({ error: SESSION_CHANGED_ERROR });
    expect(execute).not.toHaveBeenCalled();

    key = "session-a";
    let pending = guarded.execute({});
    key = "";
    release();
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });

    key = "session-a";
    pending = guarded.execute({});
    key = "session-b";
    release();
    expect(await pending).toEqual({ error: SESSION_CHANGED_ERROR });

    key = "session-a";
    pending = guarded.execute({ x: 1 });
    release();
    expect(await pending).toEqual({ value: 1 });
  });

  it("refuses once the session has expired, even with the key unchanged", async () => {
    let expired = false;
    let release;
    const execute = vi.fn(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ value: 1 });
        }),
    );
    const [guarded] = withSessionGuard([{ name: "t", execute }], () => "session-a", {
      isExpired: () => expired,
    });

    // Expired before the call: the tool never runs.
    expired = true;
    expect(await guarded.execute({})).toEqual({ error: SESSION_EXPIRED_ERROR });
    expect(execute).not.toHaveBeenCalled();

    // Expired while the tool ran: the result is dropped.
    expired = false;
    const pending = guarded.execute({});
    expired = true;
    release();
    expect(await pending).toEqual({ error: SESSION_EXPIRED_ERROR });

    expired = false;
    const fine = guarded.execute({});
    release();
    expect(await fine).toEqual({ value: 1 });
  });
});
