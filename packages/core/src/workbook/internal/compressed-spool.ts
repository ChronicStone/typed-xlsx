import {
  concatChunks,
  deflateRawSyncFlush,
  frameDeflatedBody,
  supportsCompressedSpool,
  transformChunks,
  updateCrc32,
  type PredeflatedZipEntry,
} from "../../archive/zip";
import type { StreamSheetSpool } from "../types";

const DEFLATE_FINAL_EMPTY_BLOCK = new Uint8Array([0x03, 0x00]);
const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const MIN_BATCH_BYTES = 16 * 1024;

export class CompressedSheetSpool implements StreamSheetSpool {
  private size = 0;
  private checksum = 0;
  private mode?: "raw" | "compressed";

  get compressed() {
    return this.mode === "compressed";
  }

  private constructor(private readonly inner: StreamSheetSpool) {}

  static wrap(inner: StreamSheetSpool) {
    return supportsCompressedSpool() ? new CompressedSheetSpool(inner) : inner;
  }

  async append(chunk: Uint8Array) {
    if (!chunk.length) return;
    this.mode ??= chunk.length < MIN_BATCH_BYTES ? "raw" : "compressed";
    if (!this.compressed) return this.inner.append(chunk);
    const compressed = await deflateRawSyncFlush(chunk);
    await this.inner.append(compressed);
    this.checksum = updateCrc32(this.checksum, chunk);
    this.size += chunk.length;
  }

  async appendBatch(chunks: readonly Uint8Array[]) {
    if (this.mode === "raw" || chunks.length < 2) {
      for (const chunk of chunks) await this.append(chunk);
      return;
    }
    let pending: Uint8Array[] = [];
    let bytes = 0;
    for (const chunk of chunks) {
      if (bytes && bytes + chunk.length > MAX_BATCH_BYTES) {
        await this.append(concatChunks(pending));
        pending = [];
        bytes = 0;
      }
      pending.push(chunk);
      bytes += chunk.length;
    }
    if (bytes) await this.append(concatChunks(pending));
  }

  close() {
    return this.inner.close();
  }

  async *read() {
    if (!this.compressed) {
      yield* this.inner.read();
      return;
    }
    if (!this.size) return;
    const inner = this.inner;
    async function* blocks() {
      yield* inner.read();
      yield DEFLATE_FINAL_EMPTY_BLOCK;
    }
    yield* transformChunks(blocks(), "inflate");
  }

  entry(prefix: Uint8Array, suffix: Uint8Array): PredeflatedZipEntry {
    return frameDeflatedBody(prefix, this.inner.read(), suffix, this.size, this.checksum);
  }
}
