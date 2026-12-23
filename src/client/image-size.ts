import { Option } from 'effect';

/** An image's size in pixels, as its header states it. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

const png = (view: DataView): ImageSize => ({
  width: view.getUint32(16),
  height: view.getUint32(20),
});

const gif = (view: DataView): ImageSize => ({
  width: view.getUint16(6, true),
  height: view.getUint16(8, true),
});

/** The lossy, lossless and extended forms of WebP each keep their size in another place. */
const webp = (bytes: Uint8Array, view: DataView): ImageSize | undefined => {
  switch (ascii(bytes, 12, 16)) {
    case 'VP8 ':
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    case 'VP8L': {
      const packed = view.getUint32(21, true);
      return { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8X':
      return {
        width: (view.getUint32(24, true) & 0xffffff) + 1,
        height: (view.getUint32(26, true) >>> 8) + 1,
      };
    default:
      return undefined;
  }
};

/** Whether a JPEG marker starts a frame, whose header holds the size: `C0` to `CF`, but for three that are tables. */
const startsFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const jpeg = (view: DataView): ImageSize | undefined => {
  let at = 2;
  while (view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    // A marker may be padded with any number of `FF` bytes before it.
    if (marker === 0xff) at += 1;
    else if (startsFrame(marker))
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    else at += 2 + view.getUint16(at + 2);
  }
  return undefined;
};

const read = (bytes: Uint8Array): ImageSize | undefined => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n' && ascii(bytes, 12, 16) === 'IHDR')
    return png(view);
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return gif(view);
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return webp(bytes, view);
  if (ascii(bytes, 0, 3) === '\xff\xd8\xff') return jpeg(view);
  return undefined;
};

/**
 * The size of a PNG, JPEG, GIF or WebP image, the formats every phone the app runs on can draw; none for anything else,
 * SVG and a cut-off header included. It is read from the bytes: a server's content type is only a claim.
 */
export const imageSize = (bytes: Uint8Array): Option.Option<ImageSize> => {
  try {
    return Option.filter(
      Option.fromUndefinedOr(read(bytes)),
      ({ width, height }) => width > 0 && height > 0,
    );
  } catch {
    // The header ends before the size it promises: `DataView` throws past the end.
    return Option.none();
  }
};
