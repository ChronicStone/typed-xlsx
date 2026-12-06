// A strict reader for Compound File Binary (MS-CFB) files, written from the spec separately from
// src/encrypt/cfb.ts. Besides reading streams, it checks what a lenient reader would let through:
// every sector used once, FAT and DIFAT sectors marked as such, sibling trees ordered and
// red-black balanced.

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;
const NOSTREAM = 0xffffffff;

export interface CfbEntry {
  name: string;
  type: number;
  color: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

export interface CfbFile {
  header: {
    major: number;
    sectorShift: number;
    fatSectors: number;
    difatSectors: number;
    miniFatSectors: number;
  };
  entries: CfbEntry[];
  /** Stream contents by path, e.g. "\u0006DataSpaces/Version". */
  streams: Map<string, Uint8Array>;
  /** Paths of the streams stored in the mini stream. */
  miniStreams: Set<string>;
}

function fail(message: string): never {
  throw new Error(`CFB: ${message}`);
}

export function readCompoundFile(bytes: Uint8Array): CfbFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const signature = Array.from(bytes.subarray(0, 8), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  if (signature !== "d0cf11e0a1b11ae1") fail("bad signature");
  const major = view.getUint16(26, true);
  const sectorShift = view.getUint16(30, true);
  if (major !== 3 || sectorShift !== 9) fail("expected version 3 with 512-byte sectors");
  if (view.getUint16(28, true) !== 0xfffe) fail("byte order");
  if (view.getUint16(32, true) !== 6) fail("mini sector shift");
  if (u32(56) !== 4096) fail("mini stream cutoff");
  const sectorSize = 512;
  if ((bytes.length - 512) % sectorSize !== 0) fail("file is not a whole number of sectors");
  const sectorCount = (bytes.length - 512) / sectorSize;
  const offsetOf = (sector: number) => {
    if (sector >= sectorCount) fail(`sector ${sector} is past the end`);
    return 512 + sector * sectorSize;
  };

  const fatSectors = u32(44);
  const difatSectors = u32(72);
  const fatSectorIds: number[] = [];
  for (let index = 0; index < 109; index++) {
    const id = u32(76 + index * 4);
    if (index < fatSectors) fatSectorIds.push(id);
    else if (id !== FREESECT) fail("unused header DIFAT slot is not FREESECT");
  }
  const difatIds: number[] = [];
  let difat = u32(68);
  for (let index = 0; index < difatSectors; index++) {
    difatIds.push(difat);
    const offset = offsetOf(difat);
    for (let slot = 0; slot < 127; slot++) {
      const id = u32(offset + slot * 4);
      if (fatSectorIds.length < fatSectors) fatSectorIds.push(id);
      else if (id !== FREESECT) fail("unused DIFAT slot is not FREESECT");
    }
    difat = u32(offset + 508);
  }
  if (difat !== ENDOFCHAIN) fail("DIFAT chain does not end with ENDOFCHAIN");
  if (fatSectorIds.length !== fatSectors) fail("DIFAT lists fewer FAT sectors than the header");

  const fat: number[] = [];
  for (const id of fatSectorIds) {
    const offset = offsetOf(id);
    for (let slot = 0; slot < 128; slot++) fat.push(u32(offset + slot * 4));
  }
  if (fat.length < sectorCount) fail("FAT does not cover every sector");
  for (const id of fatSectorIds)
    if (fat[id] !== FATSECT) fail(`FAT sector ${id} not marked FATSECT`);
  for (const id of difatIds) if (fat[id] !== DIFSECT) fail(`DIFAT sector ${id} not marked DIFSECT`);
  for (let sector = sectorCount; sector < fat.length; sector++) {
    if (fat[sector] !== FREESECT) fail(`FAT entry ${sector} past the end is not free`);
  }

  const owner = new Map<number, string>();
  const claim = (sector: number, label: string) => {
    const previous = owner.get(sector);
    if (previous) fail(`sector ${sector} used by ${previous} and ${label}`);
    owner.set(sector, label);
  };
  fatSectorIds.forEach((id) => claim(id, "FAT"));
  difatIds.forEach((id) => claim(id, "DIFAT"));

  const followChain = (table: number[], start: number, label: string, limit: number) => {
    const chain: number[] = [];
    for (let sector = start; sector !== ENDOFCHAIN; sector = table[sector]!) {
      if (sector >= limit) fail(`${label}: chain points to ${sector}`);
      chain.push(sector);
      if (chain.length > limit) fail(`${label}: chain loops`);
    }
    return chain;
  };
  const readChain = (start: number, label: string) => {
    const chain = followChain(fat, start, label, sectorCount);
    chain.forEach((sector) => claim(sector, label));
    const out = new Uint8Array(chain.length * sectorSize);
    chain.forEach((sector, index) =>
      out.set(bytes.subarray(offsetOf(sector), offsetOf(sector) + sectorSize), index * sectorSize),
    );
    return out;
  };

  const directory = readChain(u32(48), "directory");
  const directoryView = new DataView(directory.buffer);
  const entries: CfbEntry[] = [];
  for (let offset = 0; offset < directory.length; offset += 128) {
    const nameLength = directoryView.getUint16(offset + 64, true);
    let name = "";
    for (let char = 0; char * 2 + 2 < nameLength; char++) {
      name += String.fromCharCode(directoryView.getUint16(offset + char * 2, true));
    }
    if (directoryView.getUint32(offset + 124, true) !== 0)
      fail(`"${name}": size above 4 GiB in v3`);
    entries.push({
      name,
      type: directory[offset + 66]!,
      color: directory[offset + 67]!,
      left: directoryView.getUint32(offset + 68, true),
      right: directoryView.getUint32(offset + 72, true),
      child: directoryView.getUint32(offset + 76, true),
      start: directoryView.getUint32(offset + 116, true),
      size: directoryView.getUint32(offset + 120, true),
    });
  }
  const root = entries[0];
  if (!root || root.type !== 5 || root.name !== "Root Entry") fail("first entry is not the root");

  const miniFatBytes = u32(64) > 0 ? readChain(u32(60), "mini FAT") : new Uint8Array();
  const miniFatView = new DataView(miniFatBytes.buffer);
  const miniFat = Array.from({ length: miniFatBytes.length / 4 }, (_, i) =>
    miniFatView.getUint32(i * 4, true),
  );
  const miniStream = root.size > 0 ? readChain(root.start, "mini stream") : new Uint8Array();
  const miniOwner = new Map<number, string>();

  const compare = (a: string, b: string) => {
    if (a.length !== b.length) return a.length - b.length;
    const A = a.toUpperCase();
    const B = b.toUpperCase();
    return A < B ? -1 : A > B ? 1 : 0;
  };
  const streams = new Map<string, Uint8Array>();
  const miniStreams = new Set<string>();
  const visited = new Set<number>();
  // Walks one sibling tree: checks order and red-black rules, returns the black height.
  const walkSiblings = (
    id: number,
    low: string | null,
    high: string | null,
    parentRed: boolean,
    path: string,
  ): number => {
    if (id === NOSTREAM) return 1;
    if (visited.has(id)) fail(`entry ${id} reached twice`);
    visited.add(id);
    const entry = entries[id] ?? fail(`entry ${id} missing`);
    if (low !== null && compare(entry.name, low) <= 0) fail(`"${entry.name}" out of order`);
    if (high !== null && compare(entry.name, high) >= 0) fail(`"${entry.name}" out of order`);
    const red = entry.color === 0;
    if (red && parentRed) fail(`red "${entry.name}" has a red parent`);
    const leftHeight = walkSiblings(entry.left, low, entry.name, red, path);
    const rightHeight = walkSiblings(entry.right, entry.name, high, red, path);
    if (leftHeight !== rightHeight) fail(`unbalanced black height under "${entry.name}"`);
    const fullPath = path ? `${path}/${entry.name}` : entry.name;
    if (entry.type === 1) {
      walkSiblings(entry.child, null, null, false, fullPath);
    } else if (entry.type === 2) {
      if (entry.size === 0) streams.set(fullPath, new Uint8Array());
      else if (entry.size < 4096) {
        const chain = followChain(miniFat, entry.start, fullPath, miniFat.length);
        if (chain.length !== Math.ceil(entry.size / 64)) fail(`"${fullPath}": mini chain length`);
        const out = new Uint8Array(chain.length * 64);
        chain.forEach((mini, index) => {
          if (miniOwner.has(mini)) fail(`mini sector ${mini} used twice`);
          miniOwner.set(mini, fullPath);
          if ((mini + 1) * 64 > miniStream.length) fail(`mini sector ${mini} past the mini stream`);
          out.set(miniStream.subarray(mini * 64, mini * 64 + 64), index * 64);
        });
        streams.set(fullPath, out.subarray(0, entry.size));
        miniStreams.add(fullPath);
      } else {
        const data = readChain(entry.start, fullPath);
        if (data.length !== Math.ceil(entry.size / 512) * 512) fail(`"${fullPath}": chain length`);
        streams.set(fullPath, data.subarray(0, entry.size));
      }
    } else fail(`entry "${entry.name}" has type ${entry.type}`);
    return leftHeight + (red ? 0 : 1);
  };
  if (root.color !== 1) fail("root is not black");
  walkSiblings(root.child, null, null, false, "");
  entries.forEach((entry, id) => {
    if (id > 0 && !visited.has(id) && entry.type !== 0)
      fail(`entry "${entry.name}" is unreachable`);
  });
  for (let sector = 0; sector < sectorCount; sector++) {
    if (!owner.has(sector)) fail(`sector ${sector} is not used`);
  }

  return {
    header: { major, sectorShift, fatSectors, difatSectors, miniFatSectors: u32(64) },
    entries,
    streams,
    miniStreams,
  };
}
