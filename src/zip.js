// Minimal ZIP reader: supports stored (0) and deflate (8) entries.
// Uses Compression Streams API (DecompressionStream) for deflate; falls back with error if unavailable.

/** Helper to read little-endian numbers from a DataView */
class LEReader {
  constructor(view) { this.view = view; }
  u16(o) { return this.view.getUint16(o, true); }
  u32(o) { return this.view.getUint32(o, true); }
}

/** Normalize ZIP internal paths (no leading './', collapse './' and '../') */
function normalizePath(p) {
  if (!p) return "";
  // Convert backslashes to forward slashes per ZIP spec
  p = p.replace(/\\/g, "/");
  const parts = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") { parts.pop(); continue; }
    parts.push(seg);
  }
  return parts.join("/");
}

export class ZipReader {
  constructor(arrayBuffer) {
    this.buffer = arrayBuffer;
    this.view = new DataView(arrayBuffer);
    this.entries = new Map(); // path -> central dir entry meta
    this._parseCentralDirectory();
  }

  static async fromFile(file) {
    const buf = await file.arrayBuffer();
    return new ZipReader(buf);
  }

  /** Find End of Central Directory and read Central Directory entries */
  _parseCentralDirectory() {
    const sigEOCD = 0x06054b50;
    const sigCDH = 0x02014b50;
    const view = this.view;
    const len = view.byteLength;
    // EOCD record is at the end; search backwards up to 64KB + comment length
    let eocdOffset = -1;
    for (let i = len - 22; i >= Math.max(0, len - 65557); i--) {
      if (view.getUint32(i, true) === sigEOCD) { eocdOffset = i; break; }
    }
    if (eocdOffset < 0) throw new Error("ZIP: End of Central Directory not found");
    const le = new LEReader(view);
    const diskEntries = le.u16(eocdOffset + 10);
    const cdSize = le.u32(eocdOffset + 12);
    const cdOffset = le.u32(eocdOffset + 16);
    // Iterate central directory entries
    let off = cdOffset;
    for (let i = 0; i < diskEntries; i++) {
      const sig = view.getUint32(off, true);
      if (sig !== sigCDH) throw new Error("ZIP: Central dir signature mismatch");
      const compMethod = le.u16(off + 10);
      const crc32 = le.u32(off + 16);
      const compSize = le.u32(off + 20);
      const uncompSize = le.u32(off + 24);
      const fnameLen = le.u16(off + 28);
      const extraLen = le.u16(off + 30);
      const cmtLen = le.u16(off + 32);
      const localHeaderOffset = le.u32(off + 42);
      const nameBytes = new Uint8Array(this.buffer, off + 46, fnameLen);
      const filename = normalizePath(new TextDecoder("utf-8").decode(nameBytes));
      this.entries.set(filename, {
        filename,
        compMethod,
        compSize,
        uncompSize,
        crc32,
        localHeaderOffset,
      });
      off += 46 + fnameLen + extraLen + cmtLen;
    }
  }

  list() { return Array.from(this.entries.keys()); }

  has(path) { return this.entries.has(normalizePath(path)); }

  /** Read raw compressed data slice for an entry */
  _readLocal(entry) {
    const sigLFH = 0x04034b50;
    const off = entry.localHeaderOffset;
    const le = new LEReader(this.view);
    if (this.view.getUint32(off, true) !== sigLFH)
      throw new Error("ZIP: Local file header signature mismatch");
    const fnameLen = le.u16(off + 26);
    const extraLen = le.u16(off + 28);
    const dataOffset = off + 30 + fnameLen + extraLen;
    return new Uint8Array(this.buffer, dataOffset, entry.compSize);
  }

  /** Decompress a Zip entry to Uint8Array */
  async read(path) {
    const key = normalizePath(path);
    const entry = this.entries.get(key);
    if (!entry) throw new Error(`ZIP: Missing entry ${path}`);
    const compressed = this._readLocal(entry);
    if (entry.compMethod === 0) {
      // Stored
      return new Uint8Array(compressed);
    } else if (entry.compMethod === 8) {
      if (typeof DecompressionStream === "undefined") {
        throw new Error("ZIP: Deflate not supported in this browser (no DecompressionStream)");
      }
      // Deflate raw stream per ZIP
      const ds = new DecompressionStream("deflate-raw");
      const blob = new Blob([compressed]);
      const stream = blob.stream().pipeThrough(ds);
      const out = await new Response(stream).arrayBuffer();
      return new Uint8Array(out);
    }
    throw new Error(`ZIP: Unsupported compression method ${entry.compMethod}`);
  }

  async text(path) { return new TextDecoder("utf-8").decode(await this.read(path)); }

  async blob(path, type = undefined) {
    const data = await this.read(path);
    return new Blob([data], { type });
  }
}

