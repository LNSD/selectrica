/** The address without what follows the path, and with its escapes read; undefined for one that is not a relative path. */
const pathIn = (address: string) => {
  const path = address.replace(/[?#].*$/, '');
  // `https:`, `mailto:`, `//host` and a path from the root lead out of the skill.
  if (path === '' || /^(?:[a-z][a-z0-9+.-]*:|\/|\\)/i.test(path)) return undefined;
  try {
    return decodeURIComponent(path);
  } catch {
    return undefined;
  }
};

/**
 * The file of a skill that a link leads to: one of `paths`, or none. `from` is the path of the file the link is in, and
 * undefined for the skill's content, which lies beside the first level of files.
 */
export const linkedFile = (
  address: string,
  from: string | undefined,
  paths: ReadonlySet<string>,
): string | undefined => {
  const path = pathIn(address);
  if (path === undefined) return undefined;
  const parts = from?.split('/').slice(0, -1) ?? [];
  for (const part of path.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return undefined;
    } else if (part !== '.' && part !== '') parts.push(part);
  }
  const file = parts.join('/');
  return paths.has(file) ? file : undefined;
};
