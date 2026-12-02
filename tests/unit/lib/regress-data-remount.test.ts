import { createElement, StrictMode, type PropsWithChildren } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { putLocal, wipeLocal } from "../../../src/lib/db";
import { useEntries } from "../../../src/lib/data";
import * as db from "../../../src/lib/db";

vi.mock("../../../src/lib/auth", () => ({ getAuthState: () => ({ status: "signed-out" }), syncAllowed: () => false }));
vi.mock("../../../src/lib/sync", () => ({ requestSync: vi.fn(), syncNow: vi.fn() }));
vi.mock("../../../src/lib/supabase", () => ({ getSupabase: () => null }));

it("review: useEntries loads existing data when mounted under StrictMode", async () => {
  await wipeLocal();
  const entry = await putLocal({ ts: Date.UTC(2026, 10, 20), mood: 4, energy: 2, emotions: [], tags: [], note: "existing" });
  const wrapper = ({ children }: PropsWithChildren) => createElement(StrictMode, null, children);
  const { result } = renderHook(() => useEntries(), { wrapper });
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.entries).toEqual([entry]);
});

it("review: resubscribing during an unfinished read must start a current-generation read", async () => {
  let finish!: (rows: Awaited<ReturnType<typeof db.listEntries>>) => void;
  const pending = new Promise<Awaited<ReturnType<typeof db.listEntries>>>((resolve) => { finish = resolve; });
  const read = vi.spyOn(db, "listEntries").mockReturnValueOnce(pending).mockResolvedValue([]);
  const first = renderHook(() => useEntries());
  first.unmount();
  const second = renderHook(() => useEntries());
  finish([]);
  try {
    await waitFor(() => expect(second.result.current.ready).toBe(true));
  } finally {
    read.mockRestore();
  }
});
