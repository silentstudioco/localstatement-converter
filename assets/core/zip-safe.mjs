/**
 * Isomorphic (Browser + Web Worker + Node 24) ZIP builder and ZIP-bomb-hardened reader.
 * Uses standard Web Streams API (CompressionStream / DecompressionStream 'deflate-raw')
 * and Uint8Array / DataView with zero Node builtins.
 */

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

export const DEFAULT_ZIP_LIMITS = Object.freeze({
  maxZipBytes: 25 * 1024 * 1024,
  maxEntries: 250,
  maxSingleEntryBytes: 15 * 1024 * 1024,
  maxTotalUncompressedBytes: 60 * 1024 * 1024,
  maxCompressionRatio: 40
});

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function concatBytes(chunks) {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function deflateRawBytes(inputBytes) {
  if (typeof CompressionStream === 'undefined') {
    return null;
  }
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(inputBytes).then(() => writer.close());
  const reader = cs.readable.getReader();
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  await writePromise;
  return concatBytes(chunks);
}

async function inflateRawBounded(compressedBytes, { maxOutputBytes, maxRatio }) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this environment');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const writePromise = writer.write(compressedBytes).then(() => writer.close()).catch(() => {});

  const chunks = [];
  let totalOut = 0;
  const compLen = Math.max(1, compressedBytes.byteLength);

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        totalOut += value.byteLength;
        if (totalOut > maxOutputBytes) {
          await reader.cancel('Entry exceeds maxSingleEntryBytes').catch(() => {});
          throw new Error(`Security violation: ZIP entry exceeds maximum uncompressed size (${maxOutputBytes} bytes)`);
        }
        if (compLen >= 64 && totalOut / compLen > maxRatio) {
          await reader.cancel('Compression ratio exceeded').catch(() => {});
          throw new Error(`Security violation: suspicious ZIP compression ratio (> ${maxRatio}:1)`);
        }
        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }
  return concatBytes(chunks);
}

export async function createZipBytes(entries, { compress = true } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(String(entry.name));
    const dataBytes = entry.data instanceof Uint8Array
      ? entry.data
      : utf8Encoder.encode(String(entry.data ?? ''));
    const crc = crc32Bytes(dataBytes);
    let payload = dataBytes;
    let method = 0;

    if (compress && dataBytes.byteLength >= 64) {
      const compressed = await deflateRawBytes(dataBytes);
      if (compressed && compressed.byteLength < dataBytes.byteLength) {
        payload = compressed;
        method = 8;
      }
    }

    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const ldv = new DataView(localHeader.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, 0x0800, true);
    ldv.setUint16(8, method, true);
    ldv.setUint16(10, 0, true);
    ldv.setUint16(12, 0x5821, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, payload.byteLength, true);
    ldv.setUint32(22, dataBytes.byteLength, true);
    ldv.setUint16(26, nameBytes.byteLength, true);
    ldv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const cdv = new DataView(centralHeader.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, method, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x5821, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, payload.byteLength, true);
    cdv.setUint32(24, dataBytes.byteLength, true);
    cdv.setUint16(28, nameBytes.byteLength, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, payload);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + payload.byteLength;
  }

  const centralBytes = concatBytes(centralParts);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralBytes.byteLength, true);
  edv.setUint32(16, offset, true);
  edv.setUint16(20, 0, true);

  return concatBytes([...localParts, centralBytes, eocd]);
}

function sanitizeArchiveEntryName(rawName) {
  const normalized = String(rawName || '').replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('\0')) {
    throw new Error('Security violation: invalid ZIP entry filename');
  }
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Security violation: absolute path in ZIP entry "${normalized.slice(0, 50)}"`);
  }
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) {
    throw new Error(`Security violation: path traversal in ZIP entry "${normalized.slice(0, 50)}"`);
  }
  return normalized;
}

function findEocdOffset(bytes) {
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

/**
 * Safely extracts supported statement files (.xml, .sta, .mt940, .txt) from a ZIP Uint8Array.
 * Blocks ZIP bombs (entry count, ratio, single-entry bytes, cumulative bytes, CRC mismatch, ZipSlip).
 */
export async function extractSafeZipEntries(zipInput, customLimits = {}) {
  const limits = { ...DEFAULT_ZIP_LIMITS, ...customLimits };
  const bytes = zipInput instanceof Uint8Array
    ? zipInput
    : zipInput instanceof ArrayBuffer
      ? new Uint8Array(zipInput)
      : null;

  if (!bytes || bytes.byteLength < 22) {
    throw new Error('Invalid or empty ZIP archive');
  }
  if (bytes.byteLength > limits.maxZipBytes) {
    throw new Error(`ZIP archive exceeds maximum size (${bytes.byteLength} > ${limits.maxZipBytes} bytes)`);
  }

  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset < 0) {
    throw new Error('Corrupted ZIP archive: End of Central Directory not found');
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalEntries = dv.getUint16(eocdOffset + 10, true);
  const centralDirSize = dv.getUint32(eocdOffset + 12, true);
  const centralDirOffset = dv.getUint32(eocdOffset + 16, true);

  if (totalEntries === 0) {
    throw new Error('ZIP archive contains zero entries');
  }
  if (totalEntries > limits.maxEntries) {
    throw new Error(`Security violation: ZIP archive contains ${totalEntries} entries (max ${limits.maxEntries})`);
  }
  if (centralDirOffset + centralDirSize > bytes.byteLength) {
    throw new Error('Corrupted ZIP archive: Central Directory out of bounds');
  }

  const extracted = [];
  let ptr = centralDirOffset;
  let cumulativeUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > bytes.byteLength || dv.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Corrupted ZIP Central Directory header');
    }
    const flags = dv.getUint16(ptr + 8, true);
    if ((flags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP archives are not supported');
    }
    const method = dv.getUint16(ptr + 10, true);
    const expectedCrc = dv.getUint32(ptr + 16, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const uncompSize = dv.getUint32(ptr + 24, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localHeaderOffset = dv.getUint32(ptr + 42, true);

    if (compSize === 0xffffffff || uncompSize === 0xffffffff) {
      throw new Error('ZIP64 archives are rejected by browser memory guardrails');
    }

    const rawName = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    const safeName = sanitizeArchiveEntryName(rawName);
    if (safeName.endsWith('/') || safeName.startsWith('__MACOSX/') || safeName.split('/').pop().startsWith('.')) {
      continue;
    }

    if (uncompSize > limits.maxSingleEntryBytes) {
      throw new Error(`Security violation: ZIP entry "${safeName}" exceeds max file size (${uncompSize} > ${limits.maxSingleEntryBytes} bytes)`);
    }
    if (compSize >= 64 && uncompSize / Math.max(1, compSize) > limits.maxCompressionRatio) {
      throw new Error(`Security violation: suspicious ZIP compression ratio on "${safeName}" (> ${limits.maxCompressionRatio}:1)`);
    }
    if (cumulativeUncompressed + uncompSize > limits.maxTotalUncompressedBytes) {
      throw new Error(`Security violation: cumulative uncompressed ZIP size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
    }

    if (localHeaderOffset + 30 > bytes.byteLength || dv.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupted local ZIP header for "${safeName}"`);
    }
    const localNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Truncated compressed payload for "${safeName}"`);
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let fileBytes;
    if (method === 0) {
      fileBytes = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      fileBytes = await inflateRawBounded(compressedSlice, {
        maxOutputBytes: Math.min(limits.maxSingleEntryBytes, limits.maxTotalUncompressedBytes - cumulativeUncompressed),
        maxRatio: limits.maxCompressionRatio
      });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) in "${safeName}"`);
    }

    cumulativeUncompressed += fileBytes.byteLength;
    if (cumulativeUncompressed > limits.maxTotalUncompressedBytes) {
      throw new Error(`Security violation: cumulative uncompressed ZIP size exceeds ${limits.maxTotalUncompressedBytes} bytes`);
    }

    const actualCrc = crc32Bytes(fileBytes);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 integrity check failed for "${safeName}"`);
    }

    extracted.push({
      name: safeName,
      sizeBytes: fileBytes.byteLength,
      bytes: fileBytes,
      text: utf8Decoder.decode(fileBytes)
    });
  }

  return extracted;
}
