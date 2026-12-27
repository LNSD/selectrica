import { useAtomValue } from '@effect/atom-react';
import { StackActions, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import type { WorkspaceId } from '../../client/workspaces';
import { Button } from '../../design/button';
import { Message } from '../../design/message';
import type { KeptSkill } from '../../services/skills';
import type { Place } from '../../services/workspace-list';
import { NothingYet } from '../launch-screen';
import { ListNotLoaded } from '../request-state/list-not-loaded';
import { ScreenScroll } from '../screen-scroll';
import { underTeamViews, useUnder } from '../workspace/under';
import { tryWorkspacesAgain, workspaceView } from '../workspace/view';
import {
  backToSkillsLabel,
  loadingSkillsText,
  notLoadedText,
  skillGoneText,
  skillUnreadableText,
} from './messages';
import { refreshSkills, useSkillsOf } from './view';

/** A skill as the chosen workspace's list has it. */
export interface ListedSkill {
  readonly skill: KeptSkill;
  readonly list: ReturnType<typeof useSkillsOf>;
  /** Whose list it is. */
  readonly place: Place;
  readonly loadedAt: number;
}

interface Shown {
  readonly skill: string;
  readonly notice: ReactNode;
  readonly children: (listed: ListedSkill) => ReactNode;
}

/**
 * What the page of a skill and those of its files rest on: the skill in the chosen workspace's list. Until it is there
 * this says why, and once it leaves, that it is gone.
 */
export const OneSkill = (shown: Shown) => {
  useUnder(underTeamViews);
  const result = useAtomValue(workspaceView);
  // The phone has yet to say which workspace is chosen, whose skill this is.
  if (!AsyncResult.isSuccess(result) || result.value.status !== 'ready') return <NothingYet />;
  const { snapshot, failure, refreshing } = result.value;
  if (Option.isNone(snapshot))
    return (
      <ScreenScroll>
        {shown.notice}
        <ListNotLoaded
          of={{ failure, refreshing }}
          tryAgain={tryWorkspacesAgain}
          loadingText={loadingSkillsText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
    );
  return Option.match(snapshot.value.chosen, {
    // The account has no workspace any more.
    onNone: () => <SkillGone title={skillGoneText} notice={shown.notice} />,
    onSome: ({ id }) => <InList key={id} workspace={id} {...shown} />,
  });
};

const InList = ({
  skill: id,
  workspace,
  notice,
  children,
}: Shown & { readonly workspace: WorkspaceId }) => {
  const list = useSkillsOf(workspace);
  const { ready } = list;
  const copy = ready === undefined ? undefined : Option.getOrUndefined(ready.copy);
  const skill = copy?.skills.find((listed) => listed.id === id);
  // Whether it was ever listed while open, so that one which leaves is not taken for one still to come.
  const [wasListed, setWasListed] = useState(skill !== undefined);
  if (skill !== undefined && !wasListed) setWasListed(true);
  if (ready === undefined) return <NothingYet />;

  if (copy === undefined || (skill === undefined && !wasListed && ready.refreshing))
    return (
      <ScreenScroll>
        {notice}
        <ListNotLoaded
          of={ready}
          tryAgain={refreshSkills}
          loadingText={loadingSkillsText}
          notLoadedText={notLoadedText}
        />
      </ScreenScroll>
    );
  if (skill === undefined)
    return (
      <SkillGone
        title={copy.unreadable > 0 ? skillUnreadableText : skillGoneText}
        notice={notice}
      />
    );
  return children({ skill, list, place: ready, loadedAt: copy.loadedAt });
};

/** In place of a skill the person cannot read any more. They go back when they choose. */
export const SkillGone = ({
  title,
  notice,
}: {
  readonly title: string;
  readonly notice: ReactNode;
}) => {
  const navigation = useNavigation();
  return (
    <ScreenScroll>
      {notice}
      <View role="alert">
        <Message
          kind="notice"
          title={title}
          actions={
            <Button
              kind="secondary"
              label={backToSkillsLabel}
              onPress={() => navigation.dispatch(StackActions.popTo('Skills'))}
            />
          }
        />
      </View>
    </ScreenScroll>
  );
};
