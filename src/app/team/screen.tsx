import { NothingYet } from '../launch-screen';
import { PlaceHeading, PlacePage } from '../places/page';
import { SavedAfterName, useChosen } from '../workspace/page';
import { teamTitle } from './messages';
import { Summary } from './parts';
import { teamState } from './state';
import { useSettled, useTeam } from './view';

/**
 * Team, one of the app's places (prd-007, "Choose a workspace and read its agents"): who needs a person and what is going
 * on. It shows what the lists of agents and runtimes hold and asks for nothing.
 */
export default function Team() {
  const { chosen } = useChosen();
  const view = useTeam(chosen?.id);
  // Settled once for the whole page, so the date, the line under the title and the rows are always of the same copies.
  const shown = useSettled(view);
  const { isRead, stale, loadedAt } = shown;
  // The launch screen waits for the agents alone, so the app opens no later for the rest.
  const notRead = view.agents === undefined ? <NothingYet /> : null;
  return (
    <PlacePage
      heading={() => <PlaceHeading title={teamTitle} state={teamState(shown)} />}
      saved={(_, { now }) =>
        isRead && stale && loadedAt !== undefined ? (
          <SavedAfterName loadedAt={loadedAt} now={now} />
        ) : null
      }
    >
      {(_, { now }) => (isRead ? <Summary view={view} shown={shown} now={now} /> : notRead)}
    </PlacePage>
  );
}
