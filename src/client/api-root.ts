import { Result } from 'effect';

/** Where a self-hosted server's API is: its scheme, host and port, never a path (adr-004 decision 1). */
export interface ApiRoot {
  readonly scheme: 'https' | 'http';
  /** The host as written, lower-cased; an IPv6 literal keeps its brackets. */
  readonly host: string;
  readonly port?: number;
}

/** Why a URL names no server the app may send to. */
export type UrlProblem =
  'scheme' | 'host' | 'port' | 'bare-ipv6' | 'link-local' | 'http-not-allowed';

/** An absolute URL taken apart: its root and the path, query and fragment after it. */
interface Parsed {
  readonly root: ApiRoot;
  readonly path: string;
}

/** The root as text, such as `https://multica.example.com` or `http://[fd7a::1]:8080`. */
export const rootText = ({ scheme, host, port }: ApiRoot) =>
  `${scheme}://${host}${port === undefined ? '' : `:${port}`}`;

/** The four parts of a dotted IPv4 address, or none when it is not one. */
const ipv4 = (host: string): ReadonlyArray<number> | undefined => {
  const parts = host.split('.');
  // No leading zero: the platform's URL code reads `010` as octal, so the request would go to another host.
  if (parts.length !== 4 || !parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part)))
    return undefined;
  const octets = parts.map(Number);
  return octets.every((octet) => octet <= 255) ? octets : undefined;
};

/** The eight 16-bit groups of an IPv6 literal without brackets, or none when it is not one. */
const ipv6 = (literal: string): ReadonlyArray<number> | undefined => {
  if (!/^[0-9a-f:.]+$/.test(literal)) return undefined;
  const halves = literal.split('::');
  if (halves.length > 2) return undefined;
  const groups = (text: string) => {
    if (text === '') return [];
    const out: Array<number> = [];
    const parts = text.split(':');
    for (const [index, part] of parts.entries()) {
      // A trailing dotted IPv4 part fills the last two groups.
      const embedded = index === parts.length - 1 ? ipv4(part) : undefined;
      if (embedded !== undefined) {
        out.push((embedded[0] ?? 0) * 256 + (embedded[1] ?? 0));
        out.push((embedded[2] ?? 0) * 256 + (embedded[3] ?? 0));
      } else if (/^[0-9a-f]{1,4}$/.test(part)) out.push(Number.parseInt(part, 16));
      else return undefined;
    }
    return out;
  };
  const head = groups(halves[0] ?? '');
  const tail = groups(halves[1] ?? '');
  if (head === undefined || tail === undefined) return undefined;
  if (halves.length === 1) return head.length === 8 ? head : undefined;
  const missing = 8 - head.length - tail.length;
  return missing >= 1 ? [...head, ...Array<number>(missing).fill(0), ...tail] : undefined;
};

const hostName =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.?$/;

type Host =
  | { readonly kind: 'name'; readonly text: string }
  | { readonly kind: 'ipv4'; readonly octets: ReadonlyArray<number>; readonly text: string }
  | { readonly kind: 'ipv6'; readonly groups: ReadonlyArray<number>; readonly text: string };

const isLinkLocal = (host: Host) =>
  (host.kind === 'ipv4' && host.octets[0] === 169 && host.octets[1] === 254) ||
  (host.kind === 'ipv6' && ((host.groups[0] ?? 0) & 0xffc0) === 0xfe80);

/**
 * Whether plain HTTP is permitted to this host: loopback, the private and shared ranges, unique-local IPv6,
 * `localhost` and tailnet names, matched on the host as written, before any lookup (adr-004 decision 1). It proves
 * nothing about the network's safety, so the screen still warns.
 */
const allowsHttp = (host: Host) => {
  switch (host.kind) {
    case 'name':
      return (
        host.text === 'localhost' || host.text.endsWith('.ts.net') || host.text.endsWith('.ts.net.')
      );
    case 'ipv4': {
      const [a = 0, b = 0] = host.octets;
      return (
        a === 127 ||
        a === 10 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      );
    }
    case 'ipv6': {
      const loopback =
        host.groups.slice(0, 7).every((group) => group === 0) && host.groups[7] === 1;
      return loopback || ((host.groups[0] ?? 0) & 0xfe00) === 0xfc00;
    }
  }
};

const parseHost = (text: string): Result.Result<Host, UrlProblem> => {
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) return Result.fail('host');
    const groups = ipv6(text.slice(1, -1));
    return groups === undefined
      ? Result.fail('host')
      : Result.succeed({ kind: 'ipv6', groups, text });
  }
  if (text.includes(':')) return Result.fail(ipv6(text) === undefined ? 'host' : 'bare-ipv6');
  const octets = ipv4(text);
  if (octets !== undefined) return Result.succeed({ kind: 'ipv4', octets, text });
  if (/^[\d.]+$/.test(text)) return Result.fail('host');
  return hostName.test(text) ? Result.succeed({ kind: 'name', text }) : Result.fail('host');
};

const splitAuthority = (authority: string) => {
  const bracketEnd = authority.lastIndexOf(']');
  const colon = authority.lastIndexOf(':');
  return colon > bracketEnd && (authority.startsWith('[') || authority.indexOf(':') === colon)
    ? { host: authority.slice(0, colon), port: authority.slice(colon + 1) }
    : { host: authority, port: undefined };
};

/**
 * An absolute `http` or `https` URL taken apart, under the host rules of adr-004 decision 1: a typed address with its
 * scheme settled, or where a redirect leads.
 */
export const parseUrl = (input: string): Result.Result<Parsed, UrlProblem> => {
  const text = input.trim();
  const schemeMatch = /^(https?):\/\//i.exec(text);
  if (schemeMatch === null) return Result.fail('scheme');
  const scheme = schemeMatch[1]?.toLowerCase() === 'http' ? 'http' : 'https';
  const rest = text.slice(schemeMatch[0].length);
  const end = rest.search(/[/?#]/);
  const authority = (end === -1 ? rest : rest.slice(0, end)).toLowerCase();
  const path = end === -1 ? '' : rest.slice(end);
  if (authority.includes('@')) return Result.fail('host');
  const parts = splitAuthority(authority);
  let port: number | undefined;
  if (parts.port !== undefined) {
    if (!/^\d{1,5}$/.test(parts.port)) return Result.fail('port');
    port = Number(parts.port);
    if (port < 1 || port > 65535) return Result.fail('port');
  }
  const host = parseHost(parts.host);
  if (Result.isFailure(host)) return Result.fail(host.failure);
  if (isLinkLocal(host.success)) return Result.fail('link-local');
  if (scheme === 'http' && !allowsHttp(host.success)) return Result.fail('http-not-allowed');
  return Result.succeed({
    root: { scheme, host: host.success.text, ...(port === undefined ? {} : { port }) },
    path,
  });
};

/**
 * Whether the app may send to `url`. An address saved by an earlier build was accepted under the rules of that build, so
 * it is judged again before anything is sent to it.
 */
export const maySendTo = (url: string) => Result.isSuccess(parseUrl(url));

/** The statuses of a reply that sends the request on to its `Location`. */
export const redirectStatuses: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * `reference`, such as a redirect's `Location`, as an absolute URL when it is a path or leaves out its scheme; anything
 * else as it is. Whether the app may send there is the caller's to decide.
 */
export const absoluteFrom = (from: ApiRoot, reference: string) => {
  if (reference.startsWith('//')) return `${from.scheme}:${reference}`;
  return reference.startsWith('/') ? `${rootText(from)}${reference}` : reference;
};

/** Whether this root's host may also be reached over plain HTTP. */
export const httpAllowedAt = (root: ApiRoot) =>
  Result.isSuccess(parseUrl(rootText({ ...root, scheme: 'http' })));
