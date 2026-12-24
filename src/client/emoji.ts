import { Option } from 'effect';
import { splitGraphemes } from 'unicode-segmenter/grapheme';

/** How the server marks an avatar that is a character rather than an address (upstream `packages/ui/lib/avatar-emoji.ts`). */
const marker = 'emoji:';

/** Text that draws nothing: only white space, controls, joiners, selectors, combining marks and blank fillers. */
const invisible = /^[\s\p{Z}\p{Cc}\p{Cf}\p{M}\u115f\u1160\u2800\u3164\uffa0]*$/u;

/**
 * The one visible character an `avatar_url` holds in place of an address; none for an address, for nothing visible and
 * for more than one character (adr-020 decision 2). A character is an extended grapheme cluster, so a joined emoji, one
 * with a skin tone and a flag are each one. Hermes has no `Intl.Segmenter` to tell.
 *
 * @server present by Multica v0.15.0, unconfirmed (adr-004 decision 31)
 */
export const emojiOf = (avatarUrl: string): Option.Option<string> => {
  const value = avatarUrl.trim();
  if (!value.startsWith(marker)) return Option.none();
  const text = value.slice(marker.length).trim();
  const [first] = splitGraphemes(text);
  return first === text && !invisible.test(text) ? Option.some(text) : Option.none();
};
