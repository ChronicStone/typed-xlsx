// Writer for the Compound File Binary format (MS-CFB), version 3: 512-byte sectors, 64-byte mini
// sectors, streams under 4096 bytes in the mini stream. It only writes what an encrypted Office
// file needs: a fixed tree of storages and streams whose sizes are known up front.
//
// Every stream gets contiguous sectors, so each one is a plain slice of the output that the caller
// fills in place. This lets the encrypted package, the largest stream by far, be written straight
// into the final file instead of being built separately and copied.

export interface CompoundStream {
  name: string;
  size: number;
}

export interface CompoundStorage {
  name: string;
  children: CompoundEntry[];
}

export type CompoundEntry = CompoundStream | CompoundStorage;

export interface CompoundFile {
  bytes: Uint8Array;
  /** Each stream's bytes, as a view into `bytes`, to fill in place. */
  streams: Map<CompoundStream, Uint8Array>;
}

const SECTOR = 512;
const MINI_SECTOR = 64;
const MINI_STREAM_CUTOFF = 4096;
const IDS_PER_SECTOR = SECTOR / 4;
const HEADER_DIFAT_ENTRIES = 109;
const ENTRY_SIZE = 128;
const ENTRIES_PER_SECTOR = SECTOR / ENTRY_SIZE;

const DIFSECT = 0xfffffffc;
const FATSECT = 0xfffffffd;
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const NOSTREAM = 0xffffffff;

/** Version 3 files keep the upper 32 bits of every stream size at zero. */
export const MAX_COMPOUND_STREAM_SIZE = 0xffffffff;

const TYPE_STORAGE = 1;
const TYPE_STREAM = 2;
const TYPE_ROOT = 5;
const RED = 0;
const BLACK = 1;

interface DirectoryNode {
  name: string;
  type: number;
  stream?: CompoundStream;
  children: DirectoryNode[];
  id: number;
  left: number;
  right: number;
  child: number;
  color: number;
  start: number;
  size: number;
}

function isStorage(entry: CompoundEntry): entry is CompoundStorage {
  return "children" in entry;
}

/** Sibling order of MS-CFB 2.6.4: shorter names first, then by upper-cased UTF-16 code units. */
function compareNames(a: string, b: string) {
  if (a.length !== b.length) return a.length - b.length;
  const upperA = a.toUpperCase();
  const upperB = b.toUpperCase();
  for (let index = 0; index < upperA.length; index++) {
    const difference = upperA.charCodeAt(index) - upperB.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return 0;
}

// Siblings form a red-black tree. Splitting the sorted list at its middle fills every level but the
// deepest; colouring that level red keeps the same number of black nodes on every path.
function linkSiblings(sorted: DirectoryNode[]): number {
  if (sorted.length === 0) return NOSTREAM;
  const fullLevels = Math.floor(Math.log2(sorted.length + 1));
  const build = (from: number, to: number, depth: number): number => {
    if (from >= to) return NOSTREAM;
    const middle = (from + to) >> 1;
    const node = sorted[middle]!;
    node.color = depth >= fullLevels ? RED : BLACK;
    node.left = build(from, middle, depth + 1);
    node.right = build(middle + 1, to, depth + 1);
    return node.id;
  };
  return build(0, sorted.length, 0);
}

function checkName(name: string) {
  if (name.length === 0 || name.length > 31 || /[/\\:!]/.test(name)) {
    throw new RangeError(`Invalid compound file entry name "${name}".`);
  }
}

/**
 * Lays out a compound file holding `entries` under its root storage, writes its structure (header,
 * allocation tables, directory) and returns it with a view of every stream left for the caller to
 * fill.
 */
export function createCompoundFile(entries: CompoundEntry[]): CompoundFile {
  const nodes: DirectoryNode[] = [];
  const addNode = (name: string, type: number, stream?: CompoundStream) => {
    const node: DirectoryNode = {
      name,
      type,
      stream,
      children: [],
      id: nodes.length,
      left: NOSTREAM,
      right: NOSTREAM,
      child: NOSTREAM,
      color: BLACK,
      start: ENDOFCHAIN,
      size: 0,
    };
    nodes.push(node);
    return node;
  };
  const addChildren = (parent: DirectoryNode, children: CompoundEntry[]) => {
    const seen = new Set<string>();
    for (const entry of children) {
      checkName(entry.name);
      const key = entry.name.toUpperCase();
      if (seen.has(key)) throw new RangeError(`Duplicate compound file entry "${entry.name}".`);
      seen.add(key);
      if (isStorage(entry)) {
        const node = addNode(entry.name, TYPE_STORAGE);
        parent.children.push(node);
        addChildren(node, entry.children);
      } else {
        if (!Number.isSafeInteger(entry.size) || entry.size < 0) {
          throw new RangeError(`Invalid size ${entry.size} for stream "${entry.name}".`);
        }
        if (entry.size > MAX_COMPOUND_STREAM_SIZE) {
          throw new RangeError(
            `Stream "${entry.name}" is ${entry.size} bytes; a compound file stream holds at most ${MAX_COMPOUND_STREAM_SIZE}.`,
          );
        }
        const node = addNode(entry.name, TYPE_STREAM, entry);
        node.size = entry.size;
        parent.children.push(node);
      }
    }
  };
  const root = addNode("Root Entry", TYPE_ROOT);
  addChildren(root, entries);
  for (const node of nodes) {
    node.child = linkSiblings([...node.children].sort((a, b) => compareNames(a.name, b.name)));
  }

  const streams = nodes.filter((node) => node.type === TYPE_STREAM);
  const miniStreams = streams.filter((node) => node.size > 0 && node.size < MINI_STREAM_CUTOFF);
  const regularStreams = streams.filter((node) => node.size >= MINI_STREAM_CUTOFF);

  // Mini sectors, one contiguous run per small stream.
  let miniSectorCount = 0;
  for (const node of miniStreams) {
    node.start = miniSectorCount;
    miniSectorCount += Math.ceil(node.size / MINI_SECTOR);
  }
  const miniStreamSize = miniSectorCount * MINI_SECTOR;

  const directorySectors = Math.ceil(nodes.length / ENTRIES_PER_SECTOR);
  const miniFatSectors = Math.ceil(miniSectorCount / IDS_PER_SECTOR);
  const miniStreamSectors = Math.ceil(miniStreamSize / SECTOR);
  const regularSectors = regularStreams.reduce(
    (sum, node) => sum + Math.ceil(node.size / SECTOR),
    0,
  );
  const contentSectors = directorySectors + miniFatSectors + miniStreamSectors + regularSectors;

  // The FAT also maps its own sectors and the DIFAT sectors, so grow both until they fit.
  let fatSectors = 0;
  let difatSectors = 0;
  for (;;) {
    const total = contentSectors + fatSectors + difatSectors;
    const neededFat = Math.ceil(total / IDS_PER_SECTOR);
    const neededDifat =
      neededFat > HEADER_DIFAT_ENTRIES
        ? Math.ceil((neededFat - HEADER_DIFAT_ENTRIES) / (IDS_PER_SECTOR - 1))
        : 0;
    if (neededFat === fatSectors && neededDifat === difatSectors) break;
    fatSectors = neededFat;
    difatSectors = neededDifat;
  }
  const totalSectors = contentSectors + fatSectors + difatSectors;

  // Sector order: FAT, DIFAT, directory, mini FAT, mini stream, then each regular stream.
  let next = 0;
  const take = (count: number) => {
    const start = next;
    next += count;
    return start;
  };
  const fatStart = take(fatSectors);
  const difatStart = take(difatSectors);
  const directoryStart = take(directorySectors);
  const miniFatStart = take(miniFatSectors);
  const miniStreamStart = take(miniStreamSectors);
  for (const node of regularStreams) node.start = take(Math.ceil(node.size / SECTOR));
  root.start = miniStreamSectors > 0 ? miniStreamStart : ENDOFCHAIN;
  root.size = miniStreamSize;

  const bytes = new Uint8Array(SECTOR * (1 + totalSectors));
  const view = new DataView(bytes.buffer);
  const sectorOffset = (sector: number) => SECTOR * (1 + sector);

  // Header (MS-CFB 2.2).
  view.setUint32(0, 0xe011cfd0, true);
  view.setUint32(4, 0xe11ab1a1, true);
  view.setUint16(24, 0x003e, true); // minor version
  view.setUint16(26, 0x0003, true); // major version
  view.setUint16(28, 0xfffe, true); // little-endian
  view.setUint16(30, 9, true); // 512-byte sectors
  view.setUint16(32, 6, true); // 64-byte mini sectors
  view.setUint32(40, 0, true); // directory sectors: always 0 in version 3
  view.setUint32(44, fatSectors, true);
  view.setUint32(48, directoryStart, true);
  view.setUint32(56, MINI_STREAM_CUTOFF, true);
  view.setUint32(60, miniFatSectors > 0 ? miniFatStart : ENDOFCHAIN, true);
  view.setUint32(64, miniFatSectors, true);
  view.setUint32(68, difatSectors > 0 ? difatStart : ENDOFCHAIN, true);
  view.setUint32(72, difatSectors, true);
  for (let index = 0; index < HEADER_DIFAT_ENTRIES; index++) {
    view.setUint32(76 + index * 4, index < fatSectors ? fatStart + index : FREESECT, true);
  }

  // DIFAT sectors: the FAT sector numbers the header has no room for, 127 per sector, then a link.
  for (let index = 0; index < difatSectors; index++) {
    const offset = sectorOffset(difatStart + index);
    for (let slot = 0; slot < IDS_PER_SECTOR - 1; slot++) {
      const fatIndex = HEADER_DIFAT_ENTRIES + index * (IDS_PER_SECTOR - 1) + slot;
      view.setUint32(
        offset + slot * 4,
        fatIndex < fatSectors ? fatStart + fatIndex : FREESECT,
        true,
      );
    }
    view.setUint32(
      offset + SECTOR - 4,
      index + 1 < difatSectors ? difatStart + index + 1 : ENDOFCHAIN,
      true,
    );
  }

  // FAT: free by default, then each run chained to its end.
  const fatOffset = sectorOffset(fatStart);
  const fatEntries = fatSectors * IDS_PER_SECTOR;
  for (let index = 0; index < fatEntries; index++) {
    view.setUint32(fatOffset + index * 4, FREESECT, true);
  }
  const setFat = (sector: number, value: number) =>
    view.setUint32(fatOffset + sector * 4, value, true);
  const chain = (
    setEntry: (index: number, value: number) => void,
    start: number,
    count: number,
  ) => {
    for (let index = 0; index < count; index++) {
      setEntry(start + index, index + 1 < count ? start + index + 1 : ENDOFCHAIN);
    }
  };
  for (let index = 0; index < fatSectors; index++) setFat(fatStart + index, FATSECT);
  for (let index = 0; index < difatSectors; index++) setFat(difatStart + index, DIFSECT);
  chain(setFat, directoryStart, directorySectors);
  chain(setFat, miniFatStart, miniFatSectors);
  chain(setFat, miniStreamStart, miniStreamSectors);
  for (const node of regularStreams) chain(setFat, node.start, Math.ceil(node.size / SECTOR));

  // Mini FAT.
  if (miniFatSectors > 0) {
    const miniFatOffset = sectorOffset(miniFatStart);
    for (let index = 0; index < miniFatSectors * IDS_PER_SECTOR; index++) {
      view.setUint32(miniFatOffset + index * 4, FREESECT, true);
    }
    const setMiniFat = (sector: number, value: number) =>
      view.setUint32(miniFatOffset + sector * 4, value, true);
    for (const node of miniStreams)
      chain(setMiniFat, node.start, Math.ceil(node.size / MINI_SECTOR));
  }

  // Directory: one 128-byte entry per node, then unused entries to fill the last sector.
  const directoryOffset = sectorOffset(directoryStart);
  for (let index = 0; index < directorySectors * ENTRIES_PER_SECTOR; index++) {
    const offset = directoryOffset + index * ENTRY_SIZE;
    const node = nodes[index];
    if (!node) {
      view.setUint32(offset + 68, NOSTREAM, true);
      view.setUint32(offset + 72, NOSTREAM, true);
      view.setUint32(offset + 76, NOSTREAM, true);
      continue;
    }
    for (let char = 0; char < node.name.length; char++) {
      view.setUint16(offset + char * 2, node.name.charCodeAt(char), true);
    }
    view.setUint16(offset + 64, (node.name.length + 1) * 2, true);
    bytes[offset + 66] = node.type;
    bytes[offset + 67] = node.color;
    view.setUint32(offset + 68, node.left, true);
    view.setUint32(offset + 72, node.right, true);
    view.setUint32(offset + 76, node.child, true);
    const isStream = node.type === TYPE_STREAM;
    const hasData = node.type === TYPE_ROOT || (isStream && node.size > 0);
    view.setUint32(offset + 116, hasData ? node.start : isStream ? ENDOFCHAIN : 0, true);
    view.setUint32(offset + 120, node.size, true); // upper 32 bits stay 0 in version 3
  }

  const streamViews = new Map<CompoundStream, Uint8Array>();
  const miniStreamOffset = sectorOffset(miniStreamStart);
  for (const node of streams) {
    const offset =
      node.size === 0
        ? 0
        : node.size < MINI_STREAM_CUTOFF
          ? miniStreamOffset + node.start * MINI_SECTOR
          : sectorOffset(node.start);
    streamViews.set(node.stream!, bytes.subarray(offset, offset + node.size));
  }

  return { bytes, streams: streamViews };
}
