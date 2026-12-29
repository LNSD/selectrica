// What a `ReferenceField` holds, read from and written to two forms: Multica's Markdown, which the app keeps and sends, and
// the HTML of the native input that draws it. A chip goes out as a link only while it still says what it was made to say.

import { closesFence, codeSpan, escaped as escapedMark, fenceOf } from './markdown-blocks';

/** A reference that a tap on its chip opens: what the chip says, and the address it is sent with. */
export interface OpenReference {
  readonly kind: 'issue' | 'pull';
  readonly text: string;
  readonly address: string;
}

/** Any reference. An agent opens nothing. */
export type Reference =
  OpenReference | { readonly kind: 'agent'; readonly text: string; readonly address: string };

/** Text as typed, or a reference that is drawn as a chip and sent as a link. */
export type Piece = { readonly kind: 'text'; readonly text: string } | Reference;

// Any link in brackets and parentheses. Its label may hold brackets, in pairs, as an agent's name can.
const link = /\[((?:[^[\]`\n]|\[[^[\]`\n]*\])+)\]\(([^\s()]+)\)/g;
const pullAddress = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/;

/** The reference a link is, if it is one of those drawn as chips and its label names what it leads to. */
const referenceOf = (text: string, address: string): Reference | undefined => {
  if (/^mention:\/\/agent\/[0-9a-f-]+$/i.test(address))
    return /^@./.test(text) ? { kind: 'agent', text, address } : undefined;
  if (/^mention:\/\/issue\/[0-9a-f-]+$/i.test(address))
    return /^[a-z][a-z0-9]*-\d+$/i.test(text) ? { kind: 'issue', text, address } : undefined;
  const [, repository, number] = pullAddress.exec(address) ?? [];
  return number !== undefined && (text === `#${number}` || text === `${repository}#${number}`)
    ? { kind: 'pull', text, address }
    : undefined;
};

/**
 * Where `text` is code, in fences or between backticks, as pairs of start and end. No reference is read there. A code
 * span or a fence is what `markdown-blocks` reads as one. Lines that only an indent makes code are not found: they depend
 * on the list they stand in, which changes as a person types, so a link there is a chip, and is sent as that link.
 */
const codeIn = (text: string) => {
  const code: Array<readonly [start: number, end: number]> = [];
  let open: { readonly mark: string; readonly start: number } | undefined;
  let at = 0;
  let prose = '';
  let proseStart = 0;
  const readProse = () => {
    let read = 0;
    while (read < prose.length) {
      const next = prose.slice(read).search(/[\\`]/);
      if (next === -1) break;
      read += next;
      const rest = prose.slice(read);
      const span = codeSpan.exec(rest)?.[0];
      if (span !== undefined) code.push([proseStart + read, proseStart + read + span.length]);
      // A run of backticks that opens no code is passed whole.
      read += (escapedMark.exec(rest)?.[0] ?? span ?? /^`+/.exec(rest)?.[0] ?? '\\').length;
    }
    prose = '';
  };
  for (const line of text.split('\n')) {
    const end = at + line.length;
    if (open !== undefined) {
      if (closesFence(line, open.mark)) {
        code.push([open.start, end]);
        open = undefined;
      }
    } else {
      const mark = fenceOf(line);
      if (mark !== undefined) open = { mark, start: at };
      if (mark !== undefined || line.trim() === '') readProse();
      else {
        if (prose === '') proseStart = at;
        prose += `${line}\n`;
      }
    }
    at = end + 1;
  }
  readProse();
  if (open !== undefined) code.push([open.start, text.length]);
  return (start: number, end: number) => code.some(([from, to]) => start < to && end > from);
};

/** The pieces of a message in Markdown. A link that names something other than what it leads to stays text. */
export const piecesOf = (markdown: string): ReadonlyArray<Piece> => {
  const isCode = codeIn(markdown);
  const pieces: Array<Piece> = [];
  let read = 0;
  for (const { index, 0: whole, 1: text = '', 2: address = '' } of markdown.matchAll(link)) {
    const end = index + whole.length;
    // After these, Markdown reads no link.
    const isEscaped = index > 0 && '!\\'.includes(markdown.charAt(index - 1));
    const reference = referenceOf(text, address);
    if (isEscaped || reference === undefined || isCode(index, end)) continue;
    if (index > read) pieces.push({ kind: 'text', text: markdown.slice(read, index) });
    pieces.push(reference);
    read = end;
  }
  if (read < markdown.length) pieces.push({ kind: 'text', text: markdown.slice(read) });
  return pieces;
};

/** A reference as the link that is sent. */
export const linkOf = ({ text, address }: Reference) => `[${text}](${address})`;

/** The issue or pull request whose chip `caret` stands in. A caret at either end stands beside the chip. */
export const referenceAt = (
  pieces: ReadonlyArray<Piece>,
  caret: number,
): OpenReference | undefined => {
  let start = 0;
  for (const piece of pieces) {
    const end = start + piece.text.length;
    if (caret > start && caret < end)
      return piece.kind === 'text' || piece.kind === 'agent' ? undefined : piece;
    start = end;
  }
  return undefined;
};

/** The message to keep and send. A chip that has come to stand in code, or where Markdown reads no link, goes as text. */
export const markdownOf = (pieces: ReadonlyArray<Piece>): string => {
  const isCode = codeIn(pieces.map(({ text }) => text).join(''));
  let shown = 0;
  let markdown = '';
  for (const piece of pieces) {
    const end = shown + piece.text.length;
    const linked = piece.kind !== 'text' && !/[!\\]$/.test(markdown) && !isCode(shown, end);
    markdown += linked ? linkOf(piece) : piece.text;
    shown = end;
  }
  return markdown;
};

const escapes: { readonly [character: string]: string } = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};
const escaped = (text: string) => text.replace(/[&<>"]/g, (character) => escapes[character] ?? '');
const unescaped = (html: string) =>
  html.replace(/&(?:#(\d+)|amp|lt|gt|quot);/g, (entity, code?: string) =>
    code === undefined
      ? (Object.keys(escapes).find((character) => escapes[character] === entity) ?? entity)
      : String.fromCodePoint(Number(code)),
  );

/** The one mark every chip is given: the native input styles its mentions by it. It is not part of the text. */
export const chipIndicator = '@';

/**
 * The native input drops empty lines at the end of what it is given, and never gives this character back. On the last line
 * it keeps them.
 */
const lineKeeper = '\u200b';

/** The pieces as the native input takes them. */
export const htmlOf = (pieces: ReadonlyArray<Piece>): string => {
  const lines = pieces
    .map(({ text, ...piece }) =>
      piece.kind === 'text'
        ? escaped(text)
        : `<mention text="${escaped(text)}" indicator="${chipIndicator}" address="${escaped(piece.address)}">${escaped(text)}</mention>`,
    )
    .join('')
    .split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines[lines.length - 1] = lineKeeper;
  return `<html>${lines.map((line) => (line === '' ? '<br>' : `<p>${line}</p>`)).join('')}</html>`;
};

/**
 * What the native input holds. It keeps a chip's address after the person has edited its text, and takes chips from pasted
 * HTML, so a chip is one only when its text is whole and `links` has its link. Anything else is text.
 */
export const piecesIn = (html: string, links: ReadonlySet<string>): ReadonlyArray<Piece> => {
  const pieces: Array<Piece> = [];
  const lines = [...html.matchAll(/<(p|li|h[1-6])\b[^>]*>(.*?)<\/\1>|<br>/g)];
  lines.forEach(({ 2: line = '' }, index) => {
    if (index > 0) pieces.push({ kind: 'text', text: '\n' });
    for (const { 1: attributes, 2: held, 3: plain } of line.matchAll(
      /<mention\b([^>]*)>(.*?)<\/mention>|<[^>]*>|([^<]+)/g,
    )) {
      const text = unescaped((held ?? plain ?? '').replace(/<[^>]*>/g, ''));
      if (text === '') continue;
      const attribute = (name: string) =>
        unescaped(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes ?? '')?.[1] ?? '');
      const reference = referenceOf(text, attribute('address'));
      pieces.push(
        reference !== undefined && attribute('text') === text && links.has(linkOf(reference))
          ? reference
          : { kind: 'text', text },
      );
    }
  });
  return pieces;
};
