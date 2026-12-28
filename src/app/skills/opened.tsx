import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { useFocusEffect } from '@react-navigation/native';
import { Data, Option, Stream } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Atom from 'effect/reactivity/Atom';
import { type ComponentProps, useCallback, useMemo } from 'react';
import type { SkillId } from '../../client/skills';
import type { Links } from '../../design/markdown';
import { Text } from '../../design/text';
import { appRuntime } from '../../runtime/runtime';
import { type OpenedSkill, openSkill } from '../../services/skill-page';
import type { SkillOf, SkillText } from '../../services/skill-texts';
import type { Place } from '../../services/workspace-list';
import type { ShownList } from '../agents/saved-copy';
import { PartNotLoaded, PartNotUpdated } from '../request-state/part-not-loaded';
import { openPrompt } from '../session';
import { linkedFile } from './file-links';
import { olderContentTexts } from './messages';
import type { useSkillsOf } from './view';

/** Which skill is read, equal by value so a re-render, and the page of a file over that of its skill, read the same one. */
class SkillKey extends Data.Class<SkillOf> {}

/** The content, files and version of one skill. Leaving its pages stops its requests. */
const openedSkill = Atom.family((of: SkillKey) => appRuntime.atom(Stream.unwrap(openSkill(of))));

/** What is read of a skill for the page that shows it; undefined until the phone has said what it holds. */
export const useOpenedSkill = (place: Place, skill: SkillId): OpenedSkill | undefined => {
  const { owner, workspace, generation } = place;
  const { environment, account } = owner;
  const result = useAtomValue(
    openedSkill(new SkillKey({ environment, account, workspace, generation, skill })),
  );
  const opened = AsyncResult.isSuccess(result) ? result.value : undefined;
  const cameBack = opened?.cameBack;
  useFocusEffect(useCallback(() => cameBack?.(), [cameBack]));
  return opened;
};

/** What the page holds of the text, as one more list its date speaks for. */
export const shownText = (
  opened: OpenedSkill | undefined,
  { ready, savedCopy }: ReturnType<typeof useSkillsOf>,
): ReadonlyArray<ShownList> =>
  opened === undefined || Option.isNone(opened.text) || ready === undefined
    ? []
    : [
        {
          ready,
          savedCopy: savedCopy || Option.isSome(opened.failure),
          loadedAt: opened.text.value.loadedAt,
        },
      ];

/** The links of a text that open one of the skill's own files. `from` is the file the text is in, if it is one. */
export const useFileLinks = (
  text: SkillText | undefined,
  from: string | undefined,
  open: (file: string) => void,
): Links =>
  useMemo(() => {
    const paths = new Set(text?.files.map(({ path }) => path));
    return {
      isLink: (address) => linkedFile(address, from, paths) !== undefined,
      onPress: (address) => {
        const file = linkedFile(address, from, paths);
        if (file !== undefined) open(file);
      },
    };
  }, [text, from, open]);

/** Why the text is not there, in its place, or over a text that stays: why it could not be brought up to date. */
export const TextState = ({
  opened,
  isShown,
  texts,
}: {
  readonly opened: OpenedSkill | undefined;
  readonly isShown: boolean;
  readonly texts: ComponentProps<typeof PartNotLoaded>['texts'];
}) => {
  const prompt = useAtomSet(openPrompt);
  const loading = <Text color="textSecondary">{texts.loading}</Text>;
  if (opened === undefined) return isShown ? null : loading;
  const part = {
    failure: opened.failure,
    loading: opened.loading,
    heldUntil: opened.heldUntil,
    onTryAgain: opened.tryAgain,
    onSignInAgain: () => prompt(),
  };
  return isShown ? (
    // The connection notice and the date at the top say the rest.
    Option.isNone(opened.failure) ? null : (
      <PartNotUpdated {...part} texts={olderContentTexts} />
    )
  ) : (
    <PartNotLoaded {...part} texts={texts} placeholder={loading} />
  );
};
