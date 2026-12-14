const SIG_LOCAL_FILE = 0x04034b50;
const SIG_CENTRAL_DIR = 0x02014b50;
const SIG_END_OF_CENTRAL_DIR = 0x06054b50;
const SIG_DATA_DESCRIPTOR = 0x08074b50;
const SIG_ZIP64_END_OF_CENTRAL_DIR = 0x06064b50;
const SIG_ZIP64_END_OF_CENTRAL_DIR_LOCATOR = 0x07064b50;
const ZIP64_EXTRA_FIELD = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const DOS_EPOCH_DATE = 0x0021;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const ZIP_VERSION = 20;
const ZIP64_VERSION = 45;
/** Largest size or offset a 32-bit field holds; this value itself means "see the ZIP64 record". */
const MAX_UINT32 = 0xffffffff;
/** Largest entry count the 16-bit field of the end record holds. */
const MAX_UINT16 = 0xffff;

let crcTable: Uint32Array | undefined;

function createCrcTable() {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let value = n;

    for (let k = 0; k < 8; k += 1) {
      value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
    }

    table[n] = value >>> 0;
  }

  return table;
}

/** CRC-32 of `previous`'s bytes followed by `bytes`, in plain JavaScript. Start with 0. */
export function updateCrc32Portable(previous: number, bytes: Uint8Array) {
  const table = (crcTable ??= createCrcTable());
  let crc = ~previous;

  for (let index = 0; index < bytes.length; index += 1) {
    crc = table[(crc ^ bytes[index]!) & 0xff]! ^ (crc >>> 8);
  }

  return ~crc >>> 0;
}

type Crc32Update = (previous: number, bytes: Uint8Array) => number;

let crc32Update: Crc32Update | undefined;

// Node (22.2+), Bun and Deno have `zlib.crc32`, many times faster than the table; browsers do not.
function resolveCrc32Update(): Crc32Update {
  const zlib = (getBuiltinModule("node:zlib") ?? getBuiltinModule("zlib")) as
    | { crc32?: (data: Uint8Array, value?: number) => number }
    | undefined;
  const native = zlib?.crc32;
  if (typeof native !== "function") return updateCrc32Portable;
  return (previous, bytes) => native(bytes, previous);
}

/** CRC-32 of `previous`'s bytes followed by `bytes`. Start with 0. */
export function updateCrc32(previous: number, bytes: Uint8Array) {
  return (crc32Update ??= resolveCrc32Update())(previous, bytes);
}

export function crc32(bytes: Uint8Array) {
  return updateCrc32(0, bytes);
}

function gf2MatrixTimes(matrix: Uint32Array, vector: number) {
  let sum = 0;
  let index = 0;
  let vec = vector >>> 0;
  while (vec !== 0) {
    if (vec & 1) sum ^= matrix[index]!;
    vec >>>= 1;
    index += 1;
  }
  return sum >>> 0;
}

function gf2MatrixSquare(square: Uint32Array, matrix: Uint32Array) {
  for (let n = 0; n < 32; n += 1) {
    square[n] = gf2MatrixTimes(matrix, matrix[n]!);
  }
}

/**
 * Combines two CRC-32 checksums in O(log len2): `combineCrc32(crc32(a), crc32(b), b.length)` equals
 * `crc32(concat(a, b))`. Uses zlib's GF(2) matrix-squaring algorithm.
 */
export function combineCrc32(crc1: number, crc2: number, len2: number) {
  if (len2 <= 0) return crc1 >>> 0;

  const odd = new Uint32Array(32);
  const even = new Uint32Array(32);
  odd[0] = 0xedb88320;
  let row = 1;
  for (let n = 1; n < 32; n += 1) {
    odd[n] = row;
    row <<= 1;
  }

  gf2MatrixSquare(even, odd);
  gf2MatrixSquare(odd, even);

  let combined = crc1 >>> 0;
  let remaining = len2;
  do {
    gf2MatrixSquare(even, odd);
    if (remaining & 1) combined = gf2MatrixTimes(even, combined);
    remaining = Math.floor(remaining / 2);
    if (remaining === 0) break;

    gf2MatrixSquare(odd, even);
    if (remaining & 1) combined = gf2MatrixTimes(odd, combined);
    remaining = Math.floor(remaining / 2);
  } while (remaining !== 0);

  return (combined ^ (crc2 >>> 0)) >>> 0;
}

type SyncDeflate = (bytes: Uint8Array) => Uint8Array;

type ZlibModuleLike = Partial<typeof import("node:zlib")>;

function getBuiltinModule(specifier: string) {
  const processLike = (globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } })
    .process;

  try {
    return processLike?.getBuiltinModule?.(specifier);
  } catch {
    return undefined;
  }
}

function getNativeZlib(): ZlibModuleLike | undefined {
  return (getBuiltinModule("node:zlib") ?? getBuiltinModule("zlib")) as ZlibModuleLike | undefined;
}

export function resolveSyncDeflate(): SyncDeflate | undefined {
  const deflateRawSync = getNativeZlib()?.deflateRawSync;

  if (typeof deflateRawSync !== "function") {
    return undefined;
  }

  return (bytes) => deflateRawSync(bytes);
}

function nodeStreams() {
  return (getBuiltinModule("node:stream") ?? getBuiltinModule("stream")) as
    | typeof import("node:stream")
    | undefined;
}

export function supportsCompressedSpool() {
  const zlib = getNativeZlib();
  const streams = nodeStreams();
  return (
    typeof zlib?.deflateRaw === "function" &&
    typeof zlib.constants?.Z_SYNC_FLUSH === "number" &&
    typeof zlib.createInflateRaw === "function" &&
    typeof zlib.deflateRawSync === "function" &&
    typeof streams?.pipeline === "function" &&
    typeof streams.Readable?.from === "function"
  );
}

export async function* transformChunks(
  source: AsyncIterable<Uint8Array>,
  kind: "inflate" | "deflate",
): AsyncIterable<Uint8Array> {
  const streams = nodeStreams()!;
  const zlib = getNativeZlib()!;
  const transform =
    kind === "inflate"
      ? zlib.createInflateRaw!()
      : zlib.createDeflateRaw!({ chunkSize: 64 * 1024 });
  const input = streams.Readable.from(source, { objectMode: false });
  const done = new Promise<Error | null>((resolve) => {
    streams.pipeline(input, transform, resolve);
  });
  try {
    yield* transform;
    const error = await done;
    if (error) throw error;
  } finally {
    input.destroy();
    transform.destroy();
  }
}

const PARALLEL_DEFLATE_MIN_BYTES = 512 * 1024;
const PARALLEL_DEFLATE_WORKERS = 4;
const DEFAULT_MAX_PENDING_BLOCKS = 16;

function deflateBlock(bytes: Uint8Array, final: boolean, chunkSize?: number): Promise<Uint8Array> {
  const zlib = getNativeZlib()!;
  const options = final ? {} : { finishFlush: zlib.constants!.Z_SYNC_FLUSH, chunkSize };
  return new Promise((resolve, reject) => {
    zlib.deflateRaw!(bytes, options, (error, compressed) => {
      if (error) reject(error);
      else resolve(compressed);
    });
  });
}

export function deflateRawSyncFlush(bytes: Uint8Array) {
  return deflateRawParallel(bytes, false);
}

export class DeflatePool {
  private readonly pending: Promise<Uint8Array>[] = [];
  private next = 0;

  constructor(private readonly maxPending = DEFAULT_MAX_PENDING_BLOCKS) {}

  submit(bytes: Uint8Array) {
    const slot = this.next++ % this.maxPending;
    const previous = this.pending[slot];
    const compress = () => deflateBlock(bytes, false, 256 * 1024);
    const job = previous ? previous.then(compress, compress) : compress();
    job.catch(ignore);
    this.pending[slot] = job;
    return job;
  }
}

async function deflateRawParallel(bytes: Uint8Array, final = true) {
  if (bytes.length < PARALLEL_DEFLATE_MIN_BYTES) return deflateBlock(bytes, final);
  const step = Math.ceil(bytes.length / PARALLEL_DEFLATE_WORKERS);
  const jobs: Promise<Uint8Array>[] = [];
  for (let start = 0; start < bytes.length; start += step) {
    const end = Math.min(start + step, bytes.length);
    jobs.push(deflateBlock(bytes.subarray(start, end), final && end === bytes.length));
  }
  return concatChunks(await Promise.all(jobs));
}

export function createDeflateRawStream(): TransformStream<Uint8Array, Uint8Array> | undefined {
  const CompressionStreamConstructor = (
    globalThis as {
      CompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array>;
    }
  ).CompressionStream;

  if (typeof CompressionStreamConstructor !== "function") {
    return undefined;
  }

  try {
    return new CompressionStreamConstructor("deflate-raw");
  } catch {
    return undefined;
  }
}

interface StreamingZipEntry {
  path: Uint8Array;
  offset: number;
  crc32: number;
  method: number;
  compressedSize: number;
  size: number;
}

export interface ZipChunkSink {
  write(chunk: Uint8Array): Promise<void>;
}

export interface PredeflatedZipEntry {
  readonly kind: "predeflated";
  /** Already raw-deflated byte chunks (RFC 1951), written directly without re-compression. */
  chunks: AsyncIterable<Uint8Array>;
  /** Returns total uncompressed size and CRC-32 once `chunks` has finished yielding. */
  finish(): { size: number; crc32: number };
}

export function frameDeflatedBody(
  prefix: Uint8Array,
  body: AsyncIterable<Uint8Array>,
  suffix: Uint8Array,
  size: number,
  checksum: number,
): PredeflatedZipEntry {
  const deflate = resolveSyncDeflate()!;
  return {
    kind: "predeflated",
    chunks: (async function* () {
      yield await deflateRawSyncFlush(prefix);
      yield* body;
      yield suffix.length < 64 * 1024 ? deflate(suffix) : await deflateRawParallel(suffix, true);
    })(),
    finish: () => ({
      size: prefix.length + size + suffix.length,
      crc32: combineCrc32(
        combineCrc32(crc32(prefix), checksum, size),
        crc32(suffix),
        suffix.length,
      ),
    }),
  };
}

export type ZipEntrySource = Uint8Array | string | AsyncIterable<Uint8Array> | PredeflatedZipEntry;

function isPredeflatedZipEntry(source: ZipEntrySource): source is PredeflatedZipEntry {
  return (
    typeof source === "object" &&
    source !== null &&
    "kind" in source &&
    source.kind === "predeflated"
  );
}

const pathEncoder = new TextEncoder();

function encodePath(path: string) {
  return pathEncoder.encode(path);
}

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

function writeUint64(view: DataView, offset: number, value: number) {
  view.setBigUint64(offset, BigInt(value), true);
}

function writeLocalFileHeader(
  view: DataView,
  offset: number,
  entry: {
    path: Uint8Array;
    flags: number;
    method: number;
    crc32: number;
    compressedSize: number;
    size: number;
  },
) {
  writeUint32(view, offset, SIG_LOCAL_FILE);
  writeUint16(view, offset + 4, ZIP_VERSION);
  writeUint16(view, offset + 6, entry.flags);
  writeUint16(view, offset + 8, entry.method);
  writeUint16(view, offset + 10, 0);
  writeUint16(view, offset + 12, DOS_EPOCH_DATE);
  writeUint32(view, offset + 14, entry.crc32);
  writeUint32(view, offset + 18, entry.compressedSize);
  writeUint32(view, offset + 22, entry.size);
  writeUint16(view, offset + 26, entry.path.length);
  writeUint16(view, offset + 28, 0);
}

function writeCentralDirectoryHeader(
  view: DataView,
  offset: number,
  entry: {
    path: Uint8Array;
    flags: number;
    method: number;
    crc32: number;
    compressedSize: number;
    size: number;
    localOffset: number;
  },
  version = ZIP_VERSION,
  extraLength = 0,
) {
  writeUint32(view, offset, SIG_CENTRAL_DIR);
  writeUint16(view, offset + 4, version);
  writeUint16(view, offset + 6, version);
  writeUint16(view, offset + 8, entry.flags);
  writeUint16(view, offset + 10, entry.method);
  writeUint16(view, offset + 12, 0);
  writeUint16(view, offset + 14, DOS_EPOCH_DATE);
  writeUint32(view, offset + 16, entry.crc32);
  writeUint32(view, offset + 20, entry.compressedSize);
  writeUint32(view, offset + 24, entry.size);
  writeUint16(view, offset + 28, entry.path.length);
  writeUint16(view, offset + 30, extraLength);
  writeUint16(view, offset + 32, 0);
  writeUint16(view, offset + 34, 0);
  writeUint16(view, offset + 36, 0);
  writeUint32(view, offset + 38, 0);
  writeUint32(view, offset + 42, entry.localOffset);
}

function writeEndOfCentralDirectory(
  view: DataView,
  offset: number,
  entryCount: number,
  centralDirectorySize: number,
  centralDirectoryOffset: number,
) {
  writeUint32(view, offset, SIG_END_OF_CENTRAL_DIR);
  writeUint16(view, offset + 4, 0);
  writeUint16(view, offset + 6, 0);
  writeUint16(view, offset + 8, entryCount);
  writeUint16(view, offset + 10, entryCount);
  writeUint32(view, offset + 12, centralDirectorySize);
  writeUint32(view, offset + 16, centralDirectoryOffset);
  writeUint16(view, offset + 20, 0);
}

interface PreparedZipEntry {
  path: Uint8Array;
  flags: number;
  method: number;
  crc32: number;
  payload: Uint8Array;
  size: number;
}

type AsyncDeflate = (bytes: Uint8Array) => Promise<Uint8Array>;

/**
 * Compresses one entry at a time with the Web `CompressionStream`, which browsers and Workers have
 * without Node's zlib. Resolves `undefined` when no compressor is available.
 */
function resolveWebDeflate(): AsyncDeflate | undefined {
  if (!createDeflateRawStream()) {
    return undefined;
  }

  return async (bytes) => {
    const stream = createDeflateRawStream();

    if (!stream) {
      return bytes;
    }

    // `Response` collects the compressed chunks without a hand-written reader loop; copying the
    // input into a fresh buffer keeps `Blob` from retaining a view of the caller's memory.
    const source = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);

    return new Uint8Array(await new Response(source).arrayBuffer());
  };
}

function resolveAsyncDeflate(): AsyncDeflate | undefined {
  const zlib = getNativeZlib();
  const sync = resolveSyncDeflate();

  if (sync) {
    const canParallel =
      typeof zlib?.deflateRaw === "function" && typeof zlib.constants?.Z_SYNC_FLUSH === "number";
    return (bytes) => {
      if (canParallel && bytes.length >= PARALLEL_DEFLATE_MIN_BYTES) {
        return deflateRawParallel(bytes);
      }
      return Promise.resolve(sync(bytes));
    };
  }

  return resolveWebDeflate();
}

function prepareZipEntry(
  path: string,
  data: Uint8Array,
  compressed: Uint8Array | undefined,
): PreparedZipEntry {
  const useDeflate = compressed !== undefined && compressed.length < data.length;

  return {
    path: encodePath(path),
    flags: 0,
    method: useDeflate ? METHOD_DEFLATE : METHOD_STORED,
    crc32: crc32(data),
    payload: useDeflate ? compressed : data,
    size: data.length,
  };
}

function layoutZip(prepared: PreparedZipEntry[]) {
  let localSize = 0;
  let centralSize = 0;

  for (const entry of prepared) {
    localSize += 30 + entry.path.length + entry.payload.length;
    centralSize += 46 + entry.path.length;
  }

  // The in-memory builder writes 32-bit sizes and offsets and a 16-bit part count only. A workbook
  // this large is a streamed one (`createWorkbookStream`), whose writer switches to ZIP64.
  if (prepared.length >= MAX_UINT16) {
    throw new Error(
      `The workbook would have ${prepared.length.toLocaleString("en-US")} parts, more than the ${(MAX_UINT16 - 1).toLocaleString("en-US")} createWorkbook() can write. Use createWorkbookStream(), which writes ZIP64 archives.`,
    );
  }
  if (localSize + centralSize > MAX_UINT32 - 1) {
    throw new Error(
      "The workbook would be larger than 4 GiB, which createWorkbook() cannot write. Use createWorkbookStream(), which writes ZIP64 archives.",
    );
  }

  const output = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(output.buffer);
  const localOffsets: number[] = [];
  let offset = 0;

  for (const entry of prepared) {
    localOffsets.push(offset);
    writeLocalFileHeader(view, offset, { ...entry, compressedSize: entry.payload.length });
    output.set(entry.path, offset + 30);
    offset += 30 + entry.path.length;
    output.set(entry.payload, offset);
    offset += entry.payload.length;
  }

  const centralDirectoryOffset = offset;

  prepared.forEach((entry, index) => {
    writeCentralDirectoryHeader(view, offset, {
      ...entry,
      compressedSize: entry.payload.length,
      localOffset: localOffsets[index]!,
    });
    output.set(entry.path, offset + 46);
    offset += 46 + entry.path.length;
  });

  writeEndOfCentralDirectory(
    view,
    offset,
    prepared.length,
    offset - centralDirectoryOffset,
    centralDirectoryOffset,
  );

  return output;
}

export class ZipBuilder {
  private readonly entries: { path: string; data: Uint8Array | PredeflatedZipEntry }[] = [];

  add(path: string, data: Uint8Array | PredeflatedZipEntry) {
    this.entries.push({ path, data });
  }

  /** Compresses with Node's zlib when it is there, otherwise stores every entry. */
  build() {
    const deflate = resolveSyncDeflate();

    return layoutZip(
      this.entries.map(({ path, data }) => {
        if (isPredeflatedZipEntry(data))
          throw new Error("Streaming ZIP entries require buildAsync().");
        return prepareZipEntry(path, data, deflate?.(data));
      }),
    );
  }

  /**
   * Same layout as `build()`, but compresses with Node's zlib when it is there and otherwise with
   * the Web `CompressionStream`, so browsers and Workers get a compressed file too. Stores the
   * entries only when neither exists. Entries compress in parallel.
   */
  async buildAsync() {
    const deflate = resolveAsyncDeflate();

    const prepared = await Promise.all(
      this.entries.map(async ({ path, data }) => {
        if (!isPredeflatedZipEntry(data)) return prepareZipEntry(path, data, await deflate?.(data));
        const chunks: Uint8Array[] = [];
        for await (const chunk of data.chunks) chunks.push(chunk);
        return {
          path: encodePath(path),
          flags: 0,
          method: METHOD_DEFLATE,
          payload: concatChunks(chunks),
          ...data.finish(),
        };
      }),
    );
    return layoutZip(prepared);
  }
}

function createStreamingLocalFileHeader(path: Uint8Array, method: number) {
  const output = new Uint8Array(30 + path.length);
  writeLocalFileHeader(new DataView(output.buffer), 0, {
    path,
    flags: FLAG_DATA_DESCRIPTOR,
    method,
    crc32: 0,
    compressedSize: 0,
    size: 0,
  });
  output.set(path, 30);

  return output;
}

function createDataDescriptor(checksum: number, compressedSize: number, size: number) {
  const output = new Uint8Array(16);
  const view = new DataView(output.buffer);

  writeUint32(view, 0, SIG_DATA_DESCRIPTOR);
  writeUint32(view, 4, checksum);
  writeUint32(view, 8, compressedSize);
  writeUint32(view, 12, size);

  return output;
}

/**
 * The central directory header of a streamed entry. An entry that starts past 4 GiB gets a ZIP64
 * extra field with its uncompressed size, compressed size and offset, and 0xFFFFFFFF in the three
 * 32-bit fields. All three, not the offset alone: LibreOffice reads the field by position.
 */
function createStreamingCentralDirectoryHeader(entry: StreamingZipEntry, zip64Limit: number) {
  const zip64 = entry.offset >= zip64Limit;
  const extraLength = zip64 ? 4 + 24 : 0;
  const output = new Uint8Array(46 + entry.path.length + extraLength);
  const view = new DataView(output.buffer);
  writeCentralDirectoryHeader(
    view,
    0,
    {
      path: entry.path,
      flags: FLAG_DATA_DESCRIPTOR,
      method: entry.method,
      crc32: entry.crc32,
      compressedSize: zip64 ? MAX_UINT32 : entry.compressedSize,
      size: zip64 ? MAX_UINT32 : entry.size,
      localOffset: zip64 ? MAX_UINT32 : entry.offset,
    },
    zip64 ? ZIP64_VERSION : ZIP_VERSION,
    extraLength,
  );
  output.set(entry.path, 46);

  if (zip64) {
    const extraOffset = 46 + entry.path.length;
    writeUint16(view, extraOffset, ZIP64_EXTRA_FIELD);
    writeUint16(view, extraOffset + 2, 24);
    writeUint64(view, extraOffset + 4, entry.size);
    writeUint64(view, extraOffset + 12, entry.compressedSize);
    writeUint64(view, extraOffset + 20, entry.offset);
  }

  return output;
}

/**
 * The records that close the archive. When the entry count, the central directory size or its
 * offset doesn't fit the classic end record, a ZIP64 end record and its locator come first, and
 * the classic record holds 0xFFFF / 0xFFFFFFFF in the fields that overflow.
 */
function createEndRecords(
  entryCount: number,
  centralDirectorySize: number,
  centralDirectoryOffset: number,
  zip64Limit: number,
) {
  const zip64 =
    entryCount >= Math.min(zip64Limit, MAX_UINT16) ||
    centralDirectorySize >= zip64Limit ||
    centralDirectoryOffset >= zip64Limit;
  const zip64Size = zip64 ? 56 + 20 : 0;
  const output = new Uint8Array(zip64Size + 22);
  const view = new DataView(output.buffer);

  if (zip64) {
    const zip64EndOffset = centralDirectoryOffset + centralDirectorySize;
    writeUint32(view, 0, SIG_ZIP64_END_OF_CENTRAL_DIR);
    writeUint64(view, 4, 56 - 12);
    writeUint16(view, 12, ZIP64_VERSION);
    writeUint16(view, 14, ZIP64_VERSION);
    writeUint32(view, 16, 0);
    writeUint32(view, 20, 0);
    writeUint64(view, 24, entryCount);
    writeUint64(view, 32, entryCount);
    writeUint64(view, 40, centralDirectorySize);
    writeUint64(view, 48, centralDirectoryOffset);

    writeUint32(view, 56, SIG_ZIP64_END_OF_CENTRAL_DIR_LOCATOR);
    writeUint32(view, 60, 0);
    writeUint64(view, 64, zip64EndOffset);
    writeUint32(view, 72, 1);
  }

  writeEndOfCentralDirectory(
    view,
    zip64Size,
    zip64 && entryCount >= Math.min(zip64Limit, MAX_UINT16) ? MAX_UINT16 : entryCount,
    zip64 && centralDirectorySize >= zip64Limit ? MAX_UINT32 : centralDirectorySize,
    zip64 && centralDirectoryOffset >= zip64Limit ? MAX_UINT32 : centralDirectoryOffset,
  );

  return output;
}

async function* toAsyncChunks(
  source: Exclude<ZipEntrySource, PredeflatedZipEntry>,
): AsyncIterable<Uint8Array> {
  if (typeof source === "string") {
    yield pathEncoder.encode(source);
    return;
  }

  if (source instanceof Uint8Array) {
    yield source;
    return;
  }

  for await (const chunk of source) {
    yield chunk;
  }
}

export function concatChunks(chunks: readonly Uint8Array[]) {
  const totalLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function ignore() {}

/**
 * Writes a ZIP archive entry by entry, without knowing sizes up front. An archive past 4 GiB, or
 * with 65,535 entries or more, gets ZIP64 offsets and end records; smaller archives are plain ZIP.
 *
 * One entry stays under 4 GiB, compressed and not: its local header is written before its size is
 * known, and a reader such as LibreOffice only accepts the 64-bit sizes that follow the data when
 * that header announced them. Writing every entry that way would change every file, so an entry
 * that reaches 4 GiB throws instead.
 */
export class ZipStreamWriter {
  private readonly entries: StreamingZipEntry[] = [];
  private offset = 0;
  /** Offsets from this value on use ZIP64 records, and entries may not reach it. Lowered by tests only. */
  private readonly zip64Limit: number;

  constructor(
    private readonly sink: ZipChunkSink,
    options?: { zip64Limit?: number },
  ) {
    this.zip64Limit = options?.zip64Limit ?? MAX_UINT32;
  }

  async add(path: string, source: ZipEntrySource) {
    const encodedPath = encodePath(path);
    const entryOffset = this.offset;

    if (isPredeflatedZipEntry(source)) {
      const localHeader = createStreamingLocalFileHeader(encodedPath, METHOD_DEFLATE);
      await this.write(localHeader);

      let compressedSize = 0;
      for await (const chunk of source.chunks) {
        if (chunk.length === 0) continue;
        compressedSize += chunk.length;
        this.assertEntrySize(path, compressedSize);
        await this.write(chunk);
      }

      const { size, crc32: checksum } = source.finish();
      this.assertEntrySize(path, size);
      await this.write(createDataDescriptor(checksum, compressedSize, size));
      this.entries.push({
        path: encodedPath,
        offset: entryOffset,
        crc32: checksum,
        method: METHOD_DEFLATE,
        compressedSize,
        size,
      });
      return;
    }

    // Fast path for complete in-memory entries (styles, workbook, rels, small parts): deflate
    // synchronously with node:zlib and emit header + payload + data descriptor in one sink write.
    if (typeof source === "string" || source instanceof Uint8Array) {
      const syncDeflate = resolveSyncDeflate();
      if (syncDeflate && source.length <= 64 * 1024) {
        const raw = typeof source === "string" ? pathEncoder.encode(source) : source;
        this.assertEntrySize(path, raw.length);
        const checksum = updateCrc32(0, raw);
        const compressed = syncDeflate(raw);
        this.assertEntrySize(path, compressed.length);
        const localHeader = createStreamingLocalFileHeader(encodedPath, METHOD_DEFLATE);
        const descriptor = createDataDescriptor(checksum, compressed.length, raw.length);
        const combined = new Uint8Array(localHeader.length + compressed.length + descriptor.length);
        combined.set(localHeader, 0);
        combined.set(compressed, localHeader.length);
        combined.set(descriptor, localHeader.length + compressed.length);
        await this.write(combined);
        this.entries.push({
          path: encodedPath,
          offset: entryOffset,
          crc32: checksum,
          method: METHOD_DEFLATE,
          compressedSize: compressed.length,
          size: raw.length,
        });
        return;
      }
    }

    const nativeDeflate =
      typeof getNativeZlib()?.createDeflateRaw === "function" &&
      typeof nodeStreams()?.pipeline === "function" &&
      typeof nodeStreams()?.Readable?.from === "function";
    const webCompressor = nativeDeflate ? undefined : createDeflateRawStream();
    const method = nativeDeflate || webCompressor ? METHOD_DEFLATE : METHOD_STORED;
    const localHeader = createStreamingLocalFileHeader(encodedPath, method);

    await this.write(localHeader);

    let checksum = 0;
    let size = 0;
    let compressedSize = 0;

    if (nativeDeflate) {
      const raw = toAsyncChunks(source);
      const checkSize = (length: number) => this.assertEntrySize(path, length);
      async function* checkedInput() {
        for await (const chunk of raw) {
          size += chunk.length;
          checkSize(size);
          checksum = updateCrc32(checksum, chunk);
          yield chunk;
        }
      }
      for await (const chunk of transformChunks(checkedInput(), "deflate")) {
        compressedSize += chunk.length;
        checkSize(compressedSize);
        await this.write(chunk);
      }
    } else if (webCompressor) {
      const writer = webCompressor.writable.getWriter();
      const reader = webCompressor.readable.getReader();
      let drainError: unknown;
      const drained = (async () => {
        while (true) {
          const next = await reader.read();
          if (next.done) {
            return;
          }
          compressedSize += next.value.length;
          this.assertEntrySize(path, compressedSize);
          await this.write(next.value);
        }
      })().catch((error: unknown) => {
        drainError = error;
        reader.cancel(error).catch(ignore);
      });

      try {
        for await (const chunk of toAsyncChunks(source)) {
          checksum = updateCrc32(checksum, chunk);
          size += chunk.length;
          this.assertEntrySize(path, size);
          await writer.write(chunk);
        }
        await writer.close();
      } catch (error) {
        writer.abort(error).catch(ignore);
        await drained;
        throw drainError ?? error;
      }

      await drained;

      if (drainError !== undefined) {
        throw drainError;
      }
    } else {
      for await (const chunk of toAsyncChunks(source)) {
        checksum = updateCrc32(checksum, chunk);
        size += chunk.length;
        this.assertEntrySize(path, size);
        await this.write(chunk);
      }

      compressedSize = size;
    }

    await this.write(createDataDescriptor(checksum, compressedSize, size));

    this.entries.push({
      path: encodedPath,
      offset: entryOffset,
      crc32: checksum,
      method,
      compressedSize,
      size,
    });
  }

  async finalize() {
    const centralDirectoryOffset = this.offset;

    for (const entry of this.entries) {
      await this.write(createStreamingCentralDirectoryHeader(entry, this.zip64Limit));
    }

    await this.write(
      createEndRecords(
        this.entries.length,
        this.offset - centralDirectoryOffset,
        centralDirectoryOffset,
        this.zip64Limit,
      ),
    );
  }

  private assertEntrySize(path: string, size: number) {
    if (size >= this.zip64Limit) {
      throw new Error(
        `The file part '${path}' passed 4 GiB, more than typed-xlsx can write for one part. Split the rows across several sheets (see the streaming guide).`,
      );
    }
  }

  private async write(chunk: Uint8Array) {
    await this.sink.write(chunk);
    this.offset += chunk.length;
  }
}
