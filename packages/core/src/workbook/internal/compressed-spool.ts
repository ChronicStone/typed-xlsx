import {
  combineCrc32,
  concatChunks,
  crc32,
  DeflatePool,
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
const STREAM_DEFLATE_BLOCK_BYTES = 512 * 1024;

interface CompressedBlock {
  compressed: Promise<Uint8Array>;
  size: number;
  checksum: number;
}

/**
 * Accumulates serialized row chunks during one `commit()` and kicks off raw-deflate jobs on
 * 512 KiB blocks as soon as they are ready, overlapping compression with row serialization without
 * mutating spool state until the batch succeeds.
 */
export class PreparedSpoolBatch {
  readonly pending: Uint8Array[] = [];
  pendingBytes = 0;
  readonly blocks: CompressedBlock[] = [];

  constructor(private readonly pool: DeflatePool | undefined) {}

  push(chunk: Uint8Array) {
    if (!chunk.length) return;
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    if (this.pool && this.pendingBytes >= STREAM_DEFLATE_BLOCK_BYTES) {
      this.submitPending(this.pool);
    }
  }

  submitTail(pool: DeflatePool) {
    if (this.pendingBytes > 0) this.submitPending(pool);
  }

  discard() {
    this.pending.length = 0;
    this.pendingBytes = 0;
    this.blocks.length = 0;
  }

  private submitPending(pool: DeflatePool) {
    const bytes = this.pending.length === 1 ? this.pending[0]! : concatChunks(this.pending);
    this.blocks.push({
      compressed: pool.submit(bytes),
      size: bytes.length,
      checksum: crc32(bytes),
    });
    this.pending.length = 0;
    this.pendingBytes = 0;
  }
}

export class CompressedSheetSpool implements StreamSheetSpool {
  private size = 0;
  private checksum = 0;
  private mode?: "raw" | "compressed";
  private readonly pool = new DeflatePool(4);

  get compressed() {
    return this.mode === "compressed";
  }

  private constructor(private readonly inner: StreamSheetSpool) {}

  static wrap(inner: StreamSheetSpool) {
    return supportsCompressedSpool() ? new CompressedSheetSpool(inner) : inner;
  }

  startBatch() {
    return new PreparedSpoolBatch(this.mode === "raw" ? undefined : this.pool);
  }

  async appendPreparedBatch(batch: PreparedSpoolBatch) {
    if (this.mode === "raw") {
      if (batch.blocks.length > 0) {
        async function* inflatedBlocks() {
          for (const block of batch.blocks) yield await block.compressed;
          yield DEFLATE_FINAL_EMPTY_BLOCK;
        }
        for await (const raw of transformChunks(inflatedBlocks(), "inflate")) {
          await this.inner.append(raw);
        }
      }
      for (const chunk of batch.pending) await this.inner.append(chunk);
      return;
    }
    if (batch.blocks.length === 0) {
      await this.appendBatch(batch.pending);
      return;
    }
    this.mode = "compressed";
    batch.submitTail(this.pool);
    for (const block of batch.blocks) {
      await this.inner.append(await block.compressed);
      this.checksum = combineCrc32(this.checksum, block.checksum, block.size);
      this.size += block.size;
    }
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
