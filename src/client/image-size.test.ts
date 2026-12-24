/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Option } from 'effect';
import { imageSize } from './image-size';
import { pngOf } from './test-images';

const bytes = (...parts: ReadonlyArray<string | ReadonlyArray<number>>) =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((character) => character.charCodeAt(0)) : part,
    ),
  );

const riff = (form: string, ...rest: ReadonlyArray<number>) =>
  bytes('RIFF', [0, 0, 0, 0], 'WEBP', form, [0, 0, 0, 0], rest);

// Each is 300 wide and 200 high: 0x012c and 0x00c8.
const images: ReadonlyArray<readonly [string, Uint8Array]> = [
  ['PNG', pngOf(300, 200)],
  ['GIF', bytes('GIF89a', [0x2c, 0x01, 0xc8, 0x00])],
  ['lossy WebP', riff('VP8 ', 0, 0, 0, 0x9d, 0x01, 0x2a, 0x2c, 0x01, 0xc8, 0x00)],
  // 299 and 199 in 14 bits each, after the signature byte.
  ['lossless WebP', riff('VP8L', 0x2f, 0x2b, 0xc1, 0x31, 0x00)],
  ['extended WebP', riff('VP8X', 0, 0, 0, 0, 0x2b, 0x01, 0x00, 0xc7, 0x00, 0x00)],
  [
    'JPEG whose size follows other segments and a padded marker',
    bytes(
      [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x01, 0x02],
      [0xff, 0xc4, 0x00, 0x03, 0x00],
      [0xff, 0xff, 0xc2, 0x00, 0x11, 0x08, 0x00, 0xc8, 0x01, 0x2c],
    ),
  ],
];

describe('the size of an image', () => {
  it.each(images)('is read from a %s', (_, image) => {
    expect(imageSize(image)).toEqual(Option.some({ width: 300, height: 200 }));
  });

  it('is read from bytes that start inside a larger buffer', () => {
    //* Given
    const larger = new Uint8Array(100);
    larger.set(pngOf(300, 200), 40);

    //* When
    const size = imageSize(larger.subarray(40));

    //* Then
    expect(size).toEqual(Option.some({ width: 300, height: 200 }));
  });

  it.each([
    ['an SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>')],
    ['a web page', bytes('<!doctype html><title>Sign in</title>')],
    ['nothing', bytes()],
    ['a PNG cut off in its header', pngOf(300, 200).subarray(0, 18)],
    ['a JPEG with no frame', bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0x00])],
    ['a PNG with no width', pngOf(0, 200)],
  ])('is none for %s', (_, image) => {
    expect(imageSize(image)).toEqual(Option.none());
  });
});
