// Just enough of the ZIP format for backup files: entries stored as they are (photos, recordings and the gzipped data are
// compressed already). Any zip program can open what this writes.

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The checksum ZIP keeps of each entry. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;

/** Collects files into one ZIP. Each is read once, when it is added, so memory holds one at a time. */
export class ZipWriter {
  private readonly parts: BlobPart[] = [];
  private readonly central: { name: Uint8Array<ArrayBuffer>; crc: number; size: number; at: number }[] = [];
  private at = 0;

  async add(name: string, blob: Blob) {
    const entry = { name: new TextEncoder().encode(name), crc: crc32(new Uint8Array(await blob.arrayBuffer())), size: blob.size, at: this.at };
    const head = this.header(LOCAL, 30, entry);
    this.parts.push(head, entry.name, blob);
    this.at += 30 + entry.name.length + blob.size;
    this.central.push(entry);
  }

  private header(signature: number, length: number, e: { name: Uint8Array; crc: number; size: number }) {
    const v = new DataView(new ArrayBuffer(length));
    v.setUint32(0, signature, true);
    // A central record has one more field here (who made it), which moves the rest along by two bytes.
    const o = signature === CENTRAL ? 6 : 4;
    if (signature === CENTRAL) v.setUint16(4, 20, true);
    v.setUint16(o, 20, true);
    v.setUint16(o + 2, 0x0800, true); // Names are UTF-8.
    v.setUint16(o + 4, 0, true); // Stored, not compressed.
    v.setUint16(o + 6, 0, true);
    v.setUint16(o + 8, 0x21, true); // 1 January 1980, the earliest date there is.
    v.setUint32(o + 10, e.crc, true);
    v.setUint32(o + 14, e.size, true);
    v.setUint32(o + 18, e.size, true);
    v.setUint16(o + 22, e.name.length, true);
    return v;
  }

  finish(type: string): Blob {
    const from = this.at;
    let size = 0;
    for (const e of this.central) {
      const v = this.header(CENTRAL, 46, e);
      v.setUint32(42, e.at, true);
      this.parts.push(v, e.name);
      size += 46 + e.name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, END, true);
    end.setUint16(8, this.central.length, true);
    end.setUint16(10, this.central.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, from, true);
    this.parts.push(end);
    return new Blob(this.parts, { type });
  }
}

const view = async (b: Blob) => new DataView(await b.arrayBuffer());

/** Lists a ZIP's stored entries without reading their contents. Null when it is not a ZIP this can read. */
export async function readZip(zip: Blob): Promise<Map<string, () => Promise<Blob>> | null> {
  const tailAt = Math.max(0, zip.size - 65_557);
  const tail = await view(zip.slice(tailAt));
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) return null;
  const count = tail.getUint16(end + 10, true);
  const from = tail.getUint32(end + 16, true);
  const dir = await view(zip.slice(from, from + tail.getUint32(end + 12, true)));
  const out = new Map<string, () => Promise<Blob>>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== CENTRAL) return null;
    const stored = dir.getUint16(p + 10, true) === 0;
    const size = dir.getUint32(p + 20, true);
    const nameLength = dir.getUint16(p + 28, true);
    const at = dir.getUint32(p + 42, true);
    if (p + 46 + nameLength > dir.byteLength) return null;
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    if (stored) {
      out.set(name, async () => {
        // The entry's own header can have a different amount of extra data from the list's.
        const head = await view(zip.slice(at, at + 30));
        const start = at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        return zip.slice(start, start + size);
      });
    }
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return out;
}
