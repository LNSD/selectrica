import { Context, Effect, Layer } from 'effect';
import { LiveConnection } from '../client/live';
import { AgentList } from './agents';
import { AutopilotAllowance, AutopilotList } from './autopilots';
import { ChatList } from './chats';
import { ComputerList } from './computers';
import { ConnectionStatus } from './connection-status';
import { MemberList } from './members';
import { SkillList } from './skills';
import { SquadList } from './squads';
import { TaskList } from './tasks';
import { WeekList } from './week';
import { WorkspaceChoice } from './workspace';

export class Recovery extends Context.Service<
  Recovery,
  {
    /**
     * Brings the app up to date with the server, as the person's one try: it dials at once when live updates wait to
     * reconnect, and loads the workspace list and the shown workspace's agents, with their tasks, week and owners,
     * squads, computers, skills, conversations, and autopilots, with their allowance. It does nothing while a try runs. A load already
     * running is joined, and a list whose refusal stated a time still ahead is left out.
     */
    readonly recover: Effect.Effect<void>;
  }
>()('connection/Recovery') {}

/**
 * The one place that knows what has to run again once the connection may be back, so whoever finds that out,
 * the Connection screen's check for one, asks for the same thing and names no list.
 */
export const layer = Layer.effect(
  Recovery,
  Effect.gen(function* () {
    const status = yield* ConnectionStatus;
    const live = yield* LiveConnection;
    const workspaces = yield* WorkspaceChoice;
    const agents = yield* AgentList;
    const computers = yield* ComputerList;
    const skills = yield* SkillList;
    const tasks = yield* TaskList;
    const week = yield* WeekList;
    const members = yield* MemberList;
    const autopilots = yield* AutopilotList;
    const allowance = yield* AutopilotAllowance;
    const squads = yield* SquadList;
    const chats = yield* ChatList;
    return Recovery.of({
      recover: status.tryAgain(
        Effect.all(
          [
            live.reconnectNow,
            workspaces.refresh,
            agents.refresh,
            tasks.refresh,
            week.refresh,
            members.refresh,
            computers.refresh,
            skills.refresh,
            autopilots.refresh,
            allowance.refresh,
            squads.refresh,
            chats.refresh,
          ],
          { concurrency: 'unbounded', discard: true },
        ),
      ),
    });
  }),
);
