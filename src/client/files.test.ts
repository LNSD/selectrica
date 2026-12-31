/** @module-tag unit */
import { Option, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { FileId, fileAt } from './files';

const id = '0b9f4a52-7c1e-4d38-9a60-1f2e3d4c5b6a';
const path = `/api/attachments/${id}/download`;
const home = 'http://192.168.1.20:8080';

describe('the file an address names', () => {
  it.each([
    ['a path on the server', path],
    ['its full address', `${home}${path}`],
    ['an ID in capitals', path.replace(id, id.toUpperCase())],
  ])('is read from %s', (_, address) => {
    expect(fileAt(home, address)).toEqual(Option.some(id));
  });

  it.each([
    ['another host', `https://elsewhere.test${path}`],
    ['a host given without a scheme', `//elsewhere.test${path}`],
    ['another port', `http://192.168.1.20:9090${path}`],
    ['another scheme', `https://192.168.1.20:8080${path}`],
    ['the server as a name before another host', `http://192.168.1.20:8080@elsewhere.test${path}`],
    ['another path of the server', `/api/me?next=${path}`],
    ['a path that climbs out', `/api/attachments/${id}/../../me/download`],
    ['more after the path', `${path}/more`],
  ])('is none for %s', (_, address) => {
    expect(fileAt(home, address)).toEqual(Option.none());
  });

  it('is none for a full address while the server is not known', () => {
    expect(fileAt(undefined, `${home}${path}`)).toEqual(Option.none());
  });
});

it('the ID of a file is refused when it is no UUID, as it goes into a path', () => {
  const read = Schema.decodeUnknownOption(FileId, { errors: 'all' });
  expect(read(id)).toEqual(Option.some(id));
  expect(read('../me')).toEqual(Option.none());
});
