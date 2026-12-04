import type { StreamWorkbookSink } from "../types";

// Built from a string so bundlers leave the Node modules as runtime imports: this file must never
// make a browser bundle fail on a static `node:` import.
const nodeProtocol = "node:";
type FsPromises = typeof import("node:fs/promises");
type NodePath = typeof import("node:path");

export class FileWorkbookSink implements StreamWorkbookSink {
  private handlePromise: Promise<import("node:fs/promises").FileHandle> | undefined;

  constructor(readonly filePath: string) {}

  private async handle() {
    this.handlePromise ??= (async () => {
      const [fsp, path] = (await Promise.all([
        import(`${nodeProtocol}fs/promises`),
        import(`${nodeProtocol}path`),
      ])) as [FsPromises, NodePath];
      await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
      return await fsp.open(this.filePath, "w");
    })();
    return await this.handlePromise;
  }

  async write(chunk: Uint8Array) {
    const handle = await this.handle();
    await handle.write(chunk, 0, chunk.length, null);
  }

  async close() {
    const handle = await this.handle();
    await handle.close();
  }
}
