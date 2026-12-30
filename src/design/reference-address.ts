// Which links are references: those drawn as chips in a message field and in a reply. Read in one place, so the two never
// differ.

/** A reference that a tap on its chip opens: what the chip says, and the address it is sent with. */
export type OpenReference =
  | { readonly kind: 'issue'; readonly text: string; readonly address: string }
  | {
      readonly kind: 'pull';
      readonly text: string;
      readonly address: string;
      /** By its address, whatever its text leaves out. */
      readonly repository: string;
      readonly number: number;
    };

/** Any reference. An agent opens nothing. */
export type Reference =
  OpenReference | { readonly kind: 'agent'; readonly text: string; readonly address: string };

/**
 * Any link in brackets and parentheses, which `referenceOf` then tells from a reference. Its label may hold brackets, in
 * pairs, as an agent's name can.
 */
export const referenceLink = /\[((?:[^[\]`\n]|\[[^[\]`\n]*\])+)\]\(([^\s()]+)\)/;

const pullAddress = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)$/;

/** The pull request that an address on GitHub is of. */
export const pullAt = (address: string) => {
  const [, repository, number] = pullAddress.exec(address) ?? [];
  return repository === undefined || number === undefined
    ? undefined
    : { repository, number: Number(number) };
};

/** The reference a link is, if it is one of those drawn as chips and its label names what it leads to. */
export const referenceOf = (text: string, address: string): Reference | undefined => {
  if (/^mention:\/\/agent\/[0-9a-f-]+$/i.test(address))
    return /^@./.test(text) ? { kind: 'agent', text, address } : undefined;
  if (/^mention:\/\/issue\/[0-9a-f-]+$/i.test(address))
    return /^[a-z][a-z0-9]*-\d+$/i.test(text) ? { kind: 'issue', text, address } : undefined;
  const pull = pullAt(address);
  return pull !== undefined &&
    (text === `#${pull.number}` || text === `${pull.repository}#${pull.number}`)
    ? { kind: 'pull', text, address, ...pull }
    : undefined;
};
