import type { ImageProblem } from '../../client/image';
import type { ImageShown } from '../../design/message-image';
import type { ImageNow } from '../../services/chat-images';
import { canLoadAgain } from '../../services/chat-images';
import type { KeptImage } from '../../services/chat-transcripts';
import { imageFailedText, loadImageAgainLabel, loadingImageText } from './messages';

/** The copy a message shows: the server's smaller one, or the only one there is. */
export const copyInMessage = ({ hasSmaller }: Pick<KeptImage, 'hasSmaller'>) =>
  hasSmaller ? 'thumbnail' : 'download';
/** The copy that is as it was sent. */
export const copyWhole = ({ hasSmaller }: Pick<KeptImage, 'hasSmaller'>) =>
  hasSmaller ? 'original' : 'download';

/** What the box of an image shows. `isBroken` says that the phone could not draw what it got. */
export const shownOf = (
  now: ImageNow,
  { isBroken, loadAgain }: { readonly isBroken: boolean; readonly loadAgain: () => void },
): ImageShown => {
  const failed = (problem: ImageProblem): ImageShown => ({
    is: 'failed',
    text: imageFailedText[problem],
    // Signing in again is what helps, and loads it by itself.
    again:
      canLoadAgain(problem) && problem !== 'signed out'
        ? { label: loadImageAgainLabel, onPress: loadAgain }
        : undefined,
  });
  if (now.is === 'loading') return { is: 'loading', text: loadingImageText };
  if (now.is === 'failed') return failed(now.problem);
  return isBroken ? failed('not an image') : now;
};
