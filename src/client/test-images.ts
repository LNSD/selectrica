/** The start of a PNG image of the given size: as much as the app reads of one before it keeps it. */
export const pngOf = (width: number, height: number) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
};

/** A reply with an image, or with whatever `bytes` hold. */
export const imageReply = (bytes: Uint8Array = pngOf(64, 64)) =>
  new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/png' } });

export const redirectTo = (location: string) =>
  new Response(null, { status: 302, headers: { location } });
