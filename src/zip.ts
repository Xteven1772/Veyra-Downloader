export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  mtime?: Date;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const mins = date.getMinutes();
  const secs = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (mins << 5) | secs;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Builds a standard PKZIP archive using STORE (method 0) and UTF-8 names.
 * STORE avoids redundant recompression of already-compressed MP3/MP4/FLAC/OPUS media.
 */
export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^[/\\]+/, "").replaceAll("\\", "/");
    const nameBytes = encoder.encode(cleanName);
    const crc = crc32(entry.data);
    const size = entry.data.byteLength;
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime ?? new Date());

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, entry.data);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.length + size;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLength);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

export interface ZipFileInput {
  path: string;
  name: string;
  size: number;
  mtime?: Date;
}

const STREAM_CHUNK_SIZE = 256 * 1024;
const UINT32_MAX = 0xffff_ffff;

function crc32Update(crc: number, data: Uint8Array): number {
  let value = crc;
  for (let i = 0; i < data.length; i++) {
    value = CRC_TABLE[(value ^ data[i]) & 0xff] ^ (value >>> 8);
  }
  return value >>> 0;
}

function writeLocalHeader(nameBytes: Uint8Array, dosTime: number, dosDate: number): Uint8Array {
  const header = new Uint8Array(30 + nameBytes.length);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 0x0808, true); // data descriptor + UTF-8 name
  view.setUint16(8, 0, true);
  view.setUint16(10, dosTime, true);
  view.setUint16(12, dosDate, true);
  view.setUint32(14, 0, true); // CRC is written after streamed file data
  view.setUint32(18, 0, true);
  view.setUint32(22, 0, true);
  view.setUint16(26, nameBytes.length, true);
  view.setUint16(28, 0, true);
  header.set(nameBytes, 30);
  return header;
}

function writeDataDescriptor(crc: number, size: number): Uint8Array {
  const descriptor = new Uint8Array(16);
  const view = new DataView(descriptor.buffer);
  view.setUint32(0, 0x08074b50, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return descriptor;
}

function writeCentralHeader(
  nameBytes: Uint8Array,
  dosTime: number,
  dosDate: number,
  crc: number,
  size: number,
  localOffset: number,
): Uint8Array {
  const header = new Uint8Array(46 + nameBytes.length);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 20, true);
  view.setUint16(8, 0x0808, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, dosTime, true);
  view.setUint16(14, dosDate, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, size, true);
  view.setUint32(24, size, true);
  view.setUint16(28, nameBytes.length, true);
  view.setUint16(30, 0, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, localOffset, true);
  header.set(nameBytes, 46);
  return header;
}

async function* generateStreamingZip(entries: ZipFileInput[]): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const centralHeaders: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > UINT32_MAX) {
      throw new Error(`El archivo supera el límite ZIP clásico de 4 GB: ${entry.name}`);
    }
    if (localOffset > UINT32_MAX) throw new Error("El paquete supera el límite ZIP clásico de 4 GB.");

    const cleanName = entry.name.replace(/^[/\\]+/, "").replaceAll("\\", "/");
    const nameBytes = encoder.encode(cleanName);
    if (nameBytes.length > 0xffff) throw new Error(`El nombre de archivo es demasiado largo: ${cleanName}`);
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime ?? new Date());
    const localHeader = writeLocalHeader(nameBytes, dosTime, dosDate);
    const entryOffset = localOffset;
    yield localHeader;

    let crc = 0xffff_ffff;
    let actualSize = 0;
    const file = await Deno.open(entry.path, { read: true });
    try {
      while (true) {
        const chunk = new Uint8Array(STREAM_CHUNK_SIZE);
        const read = await file.read(chunk);
        if (read === null) break;
        if (read === 0) continue;
        const data = chunk.subarray(0, read);
        actualSize += read;
        if (actualSize > UINT32_MAX) throw new Error(`El archivo supera el límite ZIP clásico de 4 GB: ${entry.name}`);
        crc = crc32Update(crc, data);
        yield data;
      }
    } finally {
      file.close();
    }

    if (actualSize !== entry.size) {
      throw new Error(`El archivo cambió mientras se creaba el ZIP: ${entry.name}`);
    }
    crc = (crc ^ 0xffff_ffff) >>> 0;
    yield writeDataDescriptor(crc, actualSize);
    centralHeaders.push(writeCentralHeader(nameBytes, dosTime, dosDate, crc, actualSize, entryOffset));
    localOffset += localHeader.length + actualSize + 16;
  }

  const centralOffset = localOffset;
  let centralSize = 0;
  for (const header of centralHeaders) centralSize += header.length;
  if (centralOffset + centralSize > UINT32_MAX) {
    throw new Error("El paquete supera el límite ZIP clásico de 4 GB.");
  }
  for (const header of centralHeaders) yield header;

  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, centralHeaders.length, true);
  view.setUint16(10, centralHeaders.length, true);
  view.setUint32(12, centralSize, true);
  view.setUint32(16, centralOffset, true);
  view.setUint16(20, 0, true);
  yield end;
}

/**
 * Streams a STORE-only ZIP archive. File bytes are read in 256 KiB chunks, so
 * archive size does not determine peak memory use. Classic ZIP's 4 GiB limit applies.
 */
export function streamZipArchive(entries: ZipFileInput[]): ReadableStream<Uint8Array> {
  if (entries.length === 0) throw new Error("No hay archivos para empaquetar.");
  if (entries.length > 0xffff) throw new Error("ZIP clásico admite como máximo 65.535 archivos.");
  const iterator = generateStreamingZip(entries);
  const reader = iterator[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await reader.return?.(undefined);
    },
  }, { highWaterMark: 0 });
}
