import { emptyStoreData, SnapshotBillingStore, type StoreData } from "./snapshot-store";

/**
 * In-process store. Data is lost on restart and is not shared between server
 * instances, so it is only suitable for tests and quick demos.
 */
export class MemoryBillingStore extends SnapshotBillingStore {
  private data: StoreData = emptyStoreData();

  protected async load(): Promise<StoreData> {
    return this.data;
  }

  protected async save(data: StoreData): Promise<void> {
    this.data = data;
  }
}
