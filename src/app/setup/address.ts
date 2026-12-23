import { Result } from 'effect';
import { type ApiRoot, httpAllowedAt, parseUrl, type UrlProblem } from '../../client/api-root';

/** Why a typed address cannot be checked; each names the fix in the screen's wording. */
export type AddressProblem = 'empty' | UrlProblem;

// A host that parsed is an IP literal when it is bracketed or all digits and dots.
const isIpLiteral = ({ host }: ApiRoot) => /^(\[|[\d.]+$)/.test(host);

/**
 * The API root of an address the person typed: a host, IPv4 or bracketed IPv6 with an optional port and scheme.
 * A name defaults to HTTPS and an IP literal to HTTP where HTTP is permitted; a path, query or fragment is dropped,
 * since a sub-path installation is unsupported (adr-004 decision 1).
 */
export const parseAddress = (input: string): Result.Result<ApiRoot, AddressProblem> => {
  const text = input.trim();
  if (text === '') return Result.fail('empty');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return Result.map(parseUrl(text), ({ root }) => root);
  return Result.map(parseUrl(`https://${text}`), ({ root }) =>
    isIpLiteral(root) && httpAllowedAt(root) ? { ...root, scheme: 'http' } : root,
  );
};
