import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { emptyStoreData, SnapshotBillingStore, type StoreData } from "./snapshot-store";

/**
 * Stores everything in a single JSON file. Good for local development: state
 * survives restarts and you can open the file to see exactly what webhooks did.
 *
 * Each write replaces the file atomically (write a temp file, then rename).
 * It is NOT safe across multiple server instances and will not work on read-only
 * or ephemeral serverless filesystems. Use a real database in production.
 */
export class FileBillingStore extends SnapshotBillingStore {
  constructor(private readonly filePath: string) {
    super();
  }

  protected async load(): Promise<StoreData> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, "utf8")) as Partial<StoreData>;
      return { accounts: parsed.accounts ?? {}, processedEvents: parsed.processedEvents ?? {} };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyStoreData();
      throw error;
    }
  }

  protected async save(data: StoreData): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    await rename(tempPath, this.filePath);
  }
}
