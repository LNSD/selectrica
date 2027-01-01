/** @module-tag unit */
import { expect, it } from 'vitest';
import { formOf } from './form';

it('a form gives the server the file byte for byte, under the name it has on the phone', async () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x0d, 0x0a, 0x2d, 0x2d, 0x00, 0xff]);
  const { body, contentType } = formOf(
    { chat_session_id: 'one' },
    { name: 'my café "1".png', type: 'image/png', bytes },
    'b0undary',
  );
  // React Native's types, which the tests share, know no reading of a form.
  const form = (await new Response(body, {
    headers: { 'content-type': contentType },
  }).formData()) as unknown as { readonly get: (name: string) => unknown };
  const file = form.get('file') as File;
  expect(form.get('chat_session_id')).toBe('one');
  expect(file.type).toBe('image/png');
  expect(file.name).toBe('my café "1".png');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
});
