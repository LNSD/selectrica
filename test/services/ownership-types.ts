import type { AccountId } from '../../src/client/account';
import { readAgents } from '../../src/client/agents';
import { inWorkspace } from '../../src/client/workspace';
import type { WorkspaceId } from '../../src/client/workspaces';
import type {
  Environments,
  SignInDetails,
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

  const stamp: Stamp = { environment, account: { id: account, workspace } };
  // @ts-expect-error: an account is not a server.
  const wrongServer: Stamp = { environment: account, account: { id: account, workspace } };
  // @ts-expect-error: a workspace is not an account.
  const wrongAccount: Stamp = { environment, account: { id: workspace, workspace } };
  // @ts-expect-error: an account is not a workspace.
  const wrongWorkspace: Stamp = { environment, account: { id: account, workspace: account } };

  const details: SignInDetails = { kind: 'token', account };
  // @ts-expect-error: a workspace is not an account.
  const wrongDetails: SignInDetails = { kind: 'token', account: workspace };

  choice.choose(workspace);
  // @ts-expect-error: an account is not a workspace.
  choice.choose(account);

  readAgents(workspace);
  // @ts-expect-error: an account is not a workspace.
  readAgents(account);

  inWorkspace(workspace);
  // @ts-expect-error: an account is not a workspace.
  inWorkspace(account);

  return { stamp, wrongServer, wrongAccount, wrongWorkspace, details, wrongDetails };
};
