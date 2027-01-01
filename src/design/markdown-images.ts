import { codeSpan, escaped, linkSpan } from './markdown-blocks';

/** A part of the words of a block: more words, or an image that stands between them. */
export type Piece<Image> =
  { readonly kind: 'text'; readonly text: string } | { readonly kind: 'image'; readonly of: Image };

const webAddress = /^https?:\/\//i;
/** What closes a link around an image, with the address it leads to. */
const linkEnd = /^\]\(\s*(?:<([^<>]*)>|([^\s()<>]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/;

/**
 * The words of a block and the images in them, in order. `read` gives the image an address stands for, or undefined for one
 * the app may not load. That one becomes a link, or stays as written when its address is not of the web. Nothing in inline
 * code is an image. An image in a link is followed by the link. With `asWritten` nothing but the images changes.
 */
export const aroundImages = <Image>(
  text: string,
  read: (address: string, alt: string) => Image | undefined,
  { asWritten = false }: { readonly asWritten?: boolean } = {},
): ReadonlyArray<Piece<Image>> => {
  if (!text.includes('![')) return [{ kind: 'text', text }];
  const pieces: Array<Piece<Image>> = [];
  let words = '';
  const flush = () => {
    if (words.trim() !== '') pieces.push({ kind: 'text', text: words.trim() });
    words = '';
  };
  let at = 0;
  while (at < text.length) {
    const next = text.slice(at).search(/[\\`!]|\[!\[/);
    if (next === -1) break;
    words += text.slice(at, at + next);
    at += next;
    const rest = text.slice(at);
    const isLinked = rest.startsWith('[![');
    const mark = isLinked ? 2 : 1;
    const image = isLinked || rest.startsWith('![') ? linkSpan.exec(rest.slice(mark)) : null;
    const end = mark + (image?.[0].length ?? 0);
    const around = isLinked ? linkEnd.exec(rest.slice(end)) : null;
    // A `[` that starts no link is a character like any other, and the image after it is read next.
    if (image === null || (isLinked && around === null)) {
      const passed = (escaped.exec(rest) ?? codeSpan.exec(rest) ?? /^(?:`+|.)/s.exec(rest))?.[0];
      words += passed ?? rest.charAt(0);
      at += passed?.length ?? 1;
      continue;
    }
    const alt = image[1]?.trim() ?? '';
    const address = image[2] ?? image[3] ?? '';
    const written = rest.slice(0, end + (around?.[0].length ?? 0));
    const target = around?.[1] ?? around?.[2];
    const its = read(address, alt);
    at += written.length;
    if (its !== undefined) {
      flush();
      pieces.push({ kind: 'image', of: its });
      if (target !== undefined) words += `[${alt || target}](<${target}>)`;
    } else if (asWritten || !webAddress.test(address)) words += written;
    else words += `[${alt || address}](<${target ?? address}>)`;
  }
  words += text.slice(at);
  flush();
  return pieces;
};
