import type { StreamWorkbookSink } from "../types";
import { writeFileChunk } from "./file-write";

// Built from a string so bundlers leave the Node modules as runtime imports: this file must never
// make a browser bundle fail on a static `node:` import.
const nodeProtocol = "node:";
type FsPromises = typeof import("node:fs/promises");
type NodePath = typeof import("node:path");

export class FileWorkbookSink implements StreamWorkbookSink {
  private handlePromise: Promise<import("node:fs/promises").FileHandle> | undefined;
  private resolvedHandle: import("node:fs/promises").FileHandle | undefined;

  constructor(readonly filePath: string) {}

  private async handle() {
    if (this.resolvedHandle) return this.resolvedHandle;
    this.handlePromise ??= (async () => {
      const [fsp, path] = (await Promise.all([
        import(`${nodeProtocol}fs/promises`),
        import(`${nodeProtocol}path`),
      ])) as [FsPromises, NodePath];
      await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
      const opened = await fsp.open(this.filePath, "w");
      this.resolvedHandle = opened;
      return opened;
    })();
    return await this.handlePromise;
  }

  async write(chunk: Uint8Array) {
    const handle = this.resolvedHandle ?? (await this.handle());
    await writeFileChunk(handle, chunk);
  }

  async close() {
    const handle = this.resolvedHandle ?? (await this.handle());
    await handle.close();
  }
}
