import { useAtomSet, useAtomValue } from '@effect/atom-react';
import { Text } from '../../design/text';
import { WorkCard, WorkCardLoading } from '../../design/work-card';
import { PartNotLoaded } from '../request-state/part-not-loaded';
import { heldTap } from '../request-state/request-view';
import { openPrompt } from '../session';
import { Section } from './section';
import type { Work } from './standing';
import { moreWaitingText, nowCount, nowText, savedText, taskText } from './work-messages';
import { refreshTasks, type WorkView } from './work-view';

/** How many waiting tasks Now shows before it counts the rest: an agent can have hundreds. */
const shownWaiting = 5;

/**
 * What an agent is doing now: what runs, then what waits. It loads, fails and is tried again by itself, whatever the rest
 * of the page does. Nothing in it opens an issue, as the app has no screen for one.
 */
export const Now = ({
  work,
  tasks,
  now,
}: {
  /** Undefined while the tasks were never loaded. */
  readonly work: Work | undefined;
  readonly tasks: WorkView['tasks'];
  readonly now: number;
}) => {
  const { copy, saved } = tasks;
  if (work === undefined || copy === undefined)
    return (
      <Section title={nowText.title}>
        <NoWork tasks={tasks} />
      </Section>
    );
  const { running, waiting, unknown } = work;
  const items = (kind: 'running' | 'waiting' | 'unknown') =>
    work[kind].map((task) => taskText(task, kind, now, saved));
  const left = waiting.length - shownWaiting;
  return (
    <Section title={nowText.title} aside={saved ? savedText(copy.loadedAt, now) : nowCount(work)}>
      {items('running').map((item) => (
        <WorkCard key={item.id} kind="running" items={[item]} />
      ))}
      {waiting.length === 0 ? null : (
        <WorkCard kind="waiting" items={items('waiting').slice(0, shownWaiting)} />
      )}
      {left > 0 ? <Text color="textSecondary">{moreWaitingText(left)}</Text> : null}
      {unknown.length === 0 ? null : <WorkCard kind="unknown" items={items('unknown')} />}
      {running.length + waiting.length + unknown.length > 0 ? null : (
        <Text color="textSecondary">
          {copy.unreadable > 0
            ? nowText.unreadable
            : saved
              ? nowText.nothingSaved
              : nowText.nothing}
        </Text>
      )}
    </Section>
  );
};

/** In place of the tasks while none are held. */
const NoWork = ({ tasks: { ready } }: { readonly tasks: WorkView['tasks'] }) => {
  const load = useAtomSet(refreshTasks);
  const lastTry = useAtomValue(refreshTasks);
  const prompt = useAtomSet(openPrompt);
  if (ready === undefined) return null;
  return (
    <PartNotLoaded
      failure={ready.failure}
      loading={ready.refreshing}
      placeholder={<WorkCardLoading label={nowText.loading} />}
      texts={nowText}
      heldUntil={heldTap(lastTry, ready.failure)}
      onTryAgain={() => load()}
      onSignInAgain={() => prompt()}
    />
  );
};
