const MIN_SHORT_EDGE = 120;
const MIN_LONG_EDGE = 240;

const JPEG_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) {
      return null;
    }
    while (bytes[offset] === 0xff) {
      offset += 1;
    }
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) {
      return null;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) {
      return null;
    }
    if (JPEG_SOF_MARKERS.has(marker) && length >= 8) {
      return [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += length;
  }

  return null;
}

function webpDimensions(bytes) {
  if (bytes.length < 30 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    return null;
  }

  switch (bytes.toString("ascii", 12, 16)) {
    case "VP8X":
      return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
    case "VP8L": {
      if (bytes[20] !== 0x2f) {
        return null;
      }
      const packed = bytes.readUInt32LE(21);
      return [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
    }
    case "VP8 ":
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
        return null;
      }
      return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
    default:
      return null;
  }
}

function avifDimensions(bytes) {
  if (bytes.length < 24 || bytes.toString("ascii", 4, 8) !== "ftyp") {
    return null;
  }
  // AVIF image spatial extents are stored in the ispe FullBox.
  const offset = bytes.indexOf("ispe");
  if (
    offset < 4 ||
    offset + 16 > bytes.length ||
    bytes.readUInt32BE(offset - 4) < 20 ||
    offset - 4 + bytes.readUInt32BE(offset - 4) > bytes.length
  ) {
    return null;
  }
  return [bytes.readUInt32BE(offset + 8), bytes.readUInt32BE(offset + 12)];
}

function rasterDimensions(bytes, mimeType) {
  switch (mimeType) {
    case "image/jpeg":
      return jpegDimensions(bytes);
    case "image/png":
      return bytes.length >= 24 &&
        bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
        bytes.toString("ascii", 12, 16) === "IHDR"
        ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
        : null;
    case "image/gif":
      return bytes.length >= 10 && /^(GIF87a|GIF89a)$/.test(bytes.toString("ascii", 0, 6))
        ? [bytes.readUInt16LE(6), bytes.readUInt16LE(8)]
        : null;
    case "image/webp":
      return webpDimensions(bytes);
    case "image/avif":
      return avifDimensions(bytes);
    default:
      return null;
  }
}

export function isFacebookPreviewRasterMimeType(mimeType) {
  return ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"].includes(mimeType);
}

export function isUsableFacebookPreviewImage(bytes, mimeType) {
  const dimensions = rasterDimensions(bytes, mimeType);
  return dimensions !== null && Math.min(...dimensions) >= MIN_SHORT_EDGE && Math.max(...dimensions) >= MIN_LONG_EDGE;
}
