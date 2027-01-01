/** An image as it is uploaded. */
export interface ImageToUpload {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
}

/** A name inside the quotes of a header: what would end it, or the line, is written as its code, as browsers do. */
const quoted = (name: string) =>
  name.replace(/["\r\n]/g, (mark) => encodeURIComponent(mark).toUpperCase());

/**
 * A form with one file, as `multipart/form-data`. It is put together here, as the phone's own `FormData` gives a file its
 * name with every space and accent written as a code, which the server keeps as the name.
 */
export const formOf = (
  fields: Readonly<Record<string, string>>,
  { name, type, bytes }: ImageToUpload,
  boundary: string,
) => {
  const text = new TextEncoder();
  const before = text.encode(
    [
      ...Object.entries(fields).map(
        ([field, value]) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${field}"\r\n\r\n${value}\r\n`,
      ),
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${quoted(name)}"\r\n`,
      `Content-Type: ${type}\r\n\r\n`,
    ].join(''),
  );
  const after = text.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(before.length + bytes.length + after.length);
  body.set(before);
  body.set(bytes, before.length);
  body.set(after, before.length + bytes.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
};
