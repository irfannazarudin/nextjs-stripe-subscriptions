import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FileBillingStore } from "@/lib/store/file-store";
import { MemoryBillingStore } from "@/lib/store/memory-store";
import type { BillingStore } from "@/lib/store/types";
import { makeAccount } from "./helpers/fixtures";

const tempDirs: string[] = [];

async function createFileStore(): Promise<FileBillingStore> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "billing-store-"));
  tempDirs.push(dir);
  return new FileBillingStore(path.join(dir, "nested", "store.json"));
}

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

// Every BillingStore implementation must pass the same contract.
describe.each([
  ["MemoryBillingStore", async () => new MemoryBillingStore()],
  ["FileBillingStore", createFileStore],
] as const)("%s", (_name, createStore: () => Promise<BillingStore>) => {
  let store: BillingStore;

  beforeEach(async () => {
    store = await createStore();
  });

  it("returns null for unknown users and customers", async () => {
    expect(await store.getAccount("nobody")).toBeNull();
    expect(await store.findAccountByCustomerId("cus_nobody")).toBeNull();
  });

  it("saves and loads accounts by user id and by customer id", async () => {
    const account = makeAccount({ credits: 42 });
    await store.saveAccount(account);
    expect(await store.getAccount(account.userId)).toEqual(account);
    expect(await store.findAccountByCustomerId("cus_123")).toEqual(account);
  });

  it("returns copies, so callers cannot mutate stored state by accident", async () => {
    await store.saveAccount(makeAccount({ credits: 1 }));
    const loaded = await store.getAccount("user_123");
    loaded!.credits = 999;
    expect((await store.getAccount("user_123"))?.credits).toBe(1);
  });

  it("records processed event ids", async () => {
    expect(await store.hasProcessedEvent("evt_1")).toBe(false);
    await store.markEventProcessed("evt_1");
    expect(await store.hasProcessedEvent("evt_1")).toBe(true);
  });

  it("commits all writes of a successful transaction", async () => {
    await store.transaction(async (tx) => {
      await tx.saveAccount(makeAccount({ credits: 7 }));
      await tx.markEventProcessed("evt_tx");
    });
    expect((await store.getAccount("user_123"))?.credits).toBe(7);
    expect(await store.hasProcessedEvent("evt_tx")).toBe(true);
  });

  it("discards all writes of a failed transaction", async () => {
    await expect(
      store.transaction(async (tx) => {
        await tx.saveAccount(makeAccount({ credits: 7 }));
        await tx.markEventProcessed("evt_tx");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await store.getAccount("user_123")).toBeNull();
    expect(await store.hasProcessedEvent("evt_tx")).toBe(false);
  });

  it("serializes concurrent read-modify-write transactions", async () => {
    await store.saveAccount(makeAccount({ credits: 0 }));
    const increment = () =>
      store.transaction(async (tx) => {
        const account = await tx.getAccount("user_123");
        await new Promise((resolve) => setTimeout(resolve, 1));
        await tx.saveAccount({ ...account!, credits: account!.credits + 1 });
      });
    await Promise.all(Array.from({ length: 10 }, increment));
    expect((await store.getAccount("user_123"))?.credits).toBe(10);
  });
});

describe("FileBillingStore persistence", () => {
  it("persists to a readable JSON file that a new instance can load", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "billing-store-"));
    tempDirs.push(dir);
    const filePath = path.join(dir, "store.json");

    await new FileBillingStore(filePath).saveAccount(makeAccount({ credits: 3 }));

    const json = JSON.parse(await readFile(filePath, "utf8"));
    expect(json.accounts.user_123.credits).toBe(3);
    expect((await new FileBillingStore(filePath).getAccount("user_123"))?.credits).toBe(3);
  });
});
