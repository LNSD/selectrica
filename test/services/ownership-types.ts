import { Option, type Redacted } from 'effect';
import type { AccountId } from '../../src/client/account';
import { readActivity } from '../../src/client/agent-activity';
import { type AgentId, readAgents } from '../../src/client/agents';
import { readRuntimes } from '../../src/client/computers';
import type { IssuedCredential } from '../../src/client/credential';
import type { LiveConnection } from '../../src/client/live';
import { readMembers } from '../../src/client/members';
import { readRuns } from '../../src/client/runs';
import { readSkills } from '../../src/client/skills';
import { readTasks } from '../../src/client/tasks';
import { deleteToken, type TokenId } from '../../src/client/tokens';
import { inWorkspace } from '../../src/client/workspace';
import type { WorkspaceId } from '../../src/client/workspaces';
import type {
  Environments,
  SignInDetails,
  SignInId,
  Stamp,
} from '../../src/services/environment/environments';
import type { EnvironmentKey } from '../../src/services/environment/record';
import type { WorkspaceChoice } from '../../src/services/workspace';

// Checked by `just check`, never run: each expectation puts one wrong ID in an otherwise valid call. If a position
// starts to take another kind of ID, its expectation goes unused and tsc fails.
export const wrongIds = (
  environments: Environments['Service'],
  choice: WorkspaceChoice['Service'],
  environment: EnvironmentKey,
  account: AccountId,
  workspace: WorkspaceId,
  live: LiveConnection['Service'],
  credential: IssuedCredential,
  token: TokenId,
  generation: number,
  signIn: SignInId,
  secret: Redacted.Redacted<string>,
  agent: AgentId,
) => {
  environments.clearWorkspace({ environment, account, workspace });
  // @ts-expect-error: an account is not a server.
  environments.clearWorkspace({ environment: account, account, workspace });
  // @ts-expect-error: a workspace is not an account.
  environments.clearWorkspace({ environment, account: workspace, workspace });
  // @ts-expect-error: an account is not a workspace.
  environments.clearWorkspace({ environment, account, workspace: account });

  environments.clearAccount({ environment, account });
  // @ts-expect-error: an account is not a server.
  environments.clearAccount({ environment: account, account });
  // @ts-expect-error: a workspace is not an account.
  environments.clearAccount({ environment, account: workspace });

  const stamp: Stamp = { environment, account: { id: account, workspace, generation } };
  const wrongServer: Stamp = {
    // @ts-expect-error: an account is not a server.
    environment: account,
    account: { id: account, workspace, generation },
  };
  // @ts-expect-error: a workspace is not an account.
  const wrongAccount: Stamp = { environment, account: { id: workspace, workspace, generation } };
  const wrongWorkspace: Stamp = {
    environment,
    // @ts-expect-error: an account is not a workspace.
    account: { id: account, workspace: account, generation },
  };
  // @ts-expect-error: an account's data is not written without the generation its work began under.
  const noGeneration: Stamp = { environment, account: { id: account, workspace } };

  const details: SignInDetails = { kind: 'token', account };
  // @ts-expect-error: a workspace is not an account.
  const wrongDetails: SignInDetails = { kind: 'token', account: workspace };

  environments.endSignIn(environment, signIn);
  // @ts-expect-error: a server is not a sign-in.
  environments.endSignIn(environment, environment);
  // @ts-expect-error: an account is not a sign-in.
  environments.endSignIn(environment, account);
  // @ts-expect-error: a sign-in is not a server.
  environments.endSignIn(signIn, signIn);

  environments.renew(environment, signIn, secret);
  // @ts-expect-error: a server is not a sign-in.
  environments.renew(environment, environment, secret);
  // @ts-expect-error: an account is not a sign-in.
  environments.renew(environment, account, secret);
  // @ts-expect-error: a sign-in is not a server.
  environments.renew(signIn, signIn, secret);

  choice.choose(workspace);
  // @ts-expect-error: an account is not a workspace.
  choice.choose(account);

  readAgents(workspace);
  // @ts-expect-error: an account is not a workspace.
  readAgents(account);

  readRuntimes(workspace);
  // @ts-expect-error: an account is not a workspace.
  readRuntimes(account);

  readSkills(workspace);
  // @ts-expect-error: an account is not a workspace.
  readSkills(account);

  readTasks(workspace);
  // @ts-expect-error: an account is not a workspace.
  readTasks(account);

  readActivity(workspace);
  // @ts-expect-error: an account is not a workspace.
  readActivity(account);

  readMembers(workspace);
  // @ts-expect-error: an account is not a workspace.
  readMembers(account);

  const page = { limit: 1, before: Option.none<string>() };
  readRuns(workspace, agent, page);
  // @ts-expect-error: an agent is not a workspace.
  readRuns(agent, agent, page);
  // @ts-expect-error: a workspace is not an agent.
  readRuns(workspace, workspace, page);

  inWorkspace(workspace);
  // @ts-expect-error: an account is not a workspace.
  inWorkspace(account);
  // @ts-expect-error: a token is not a workspace.
  inWorkspace(token);

  live.open(workspace);
  // @ts-expect-error: an account is not a workspace.
  live.open(account);
  // @ts-expect-error: a token is not a workspace.
  live.open(token);

  deleteToken(credential, token);
  // @ts-expect-error: a workspace is not a token.
  deleteToken(credential, workspace);
  // @ts-expect-error: an account is not a token.
  deleteToken(credential, account);

  return { stamp, wrongServer, wrongAccount, wrongWorkspace, noGeneration, details, wrongDetails };
};
