import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTxFlow } from "./useTxFlow";

type Ctx = { idempotencyKey: string } | undefined;

describe("useTxFlow retry, idempotency and rollback", () => {
  it("reuses the original idempotencyKey when retrying", async () => {
    const keys: string[] = [];
    const submit = vi
      .fn()
      .mockImplementationOnce(async (ctx: Ctx) => {
        keys.push(ctx!.idempotencyKey);
        throw new Error("network down");
      })
      .mockImplementationOnce(async (ctx: Ctx) => {
        keys.push(ctx!.idempotencyKey);
        return { hash: "h1", ledger: 7 };
      });
    const { result } = renderHook(() => useTxFlow("testnet"));

    await act(async () => {
      await result.current.run(submit).catch(() => undefined);
    });
    await act(async () => {
      await result.current.retry();
    });

    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(result.current.result?.hash).toBe("h1");
    expect(result.current.error).toBeNull();
  });

  it("rejects a second submit while one is pending and does not call submit again", async () => {
    let resolveFirst: (v: { hash: string }) => void = () => undefined;
    const first = vi.fn(
      () => new Promise<{ hash: string }>((resolve) => (resolveFirst = resolve))
    );
    const second = vi.fn(async () => ({ hash: "second" }));
    const { result } = renderHook(() => useTxFlow("testnet"));

    let firstPromise: Promise<unknown> = Promise.resolve();
    act(() => {
      firstPromise = result.current.run(first);
    });
    await act(async () => {
      await expect(result.current.run(second)).rejects.toThrow(/already in progress/);
      expect(await result.current.retry()).toBeUndefined();
    });
    expect(second).not.toHaveBeenCalled();

    await act(async () => {
      resolveFirst({ hash: "first" });
      await firstPromise;
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(result.current.result?.hash).toBe("first");
  });

  it("rolls back the optimistic result when submit fails", async () => {
    let rejectSubmit: (e: Error) => void = () => undefined;
    const submit = vi.fn(() => new Promise<{ hash: string }>((_, reject) => (rejectSubmit = reject)));
    const { result } = renderHook(() => useTxFlow("testnet"));

    let p: Promise<unknown> = Promise.resolve();
    act(() => {
      p = result.current.run(submit, { hash: "optimistic" }).catch(() => undefined);
    });
    expect(result.current.optimistic).toBe(true);
    expect(result.current.result).toEqual({ hash: "optimistic", network: "testnet" });

    await act(async () => {
      rejectSubmit(new Error("boom"));
      await p;
    });
    expect(result.current.optimistic).toBe(false);
    expect(result.current.result).toBeNull();
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBe("boom");
  });
});
