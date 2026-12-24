import { Option } from 'effect';
import type { Checked, Problem, StepId } from '../../client/server-check';
import type { AddressProblem } from './address';

/** The steps of connecting to a self-hosted server, as the step line names them. */
export const selfHostedSteps = ['Server', 'Email', 'Code'] as const;

export const stepNames: { readonly [S in StepId]: string } = {
  reach: 'Reachability',
  secure: 'Connection security',
  identify: 'Multica identity',
};

/** What a typed address needs, shown under the field. An empty field needs nothing. */
export const addressProblemText: { readonly [P in AddressProblem]: string | undefined } = {
  empty: undefined,
  scheme: 'Use an address starting with https:// or http://, or just the host name.',
  host: 'Enter a host name or IP address, such as multica.example.com.',
  port: 'The port must be a number from 1 to 65535.',
  'bare-ipv6': 'Put an IPv6 address in brackets, such as [fd7a::1].',
  'link-local':
    "Link-local addresses aren't supported. Use the server's network or tailnet address.",
  'http-not-allowed':
    'Plain HTTP is allowed only for local, private and tailnet addresses. Use https:// for this server.',
};

const tookTooLong = {
  title: "The server didn't finish answering within 10 seconds",
  fix: 'Check the address and this phone’s connection, then try again.',
};

/** The failed step in the person's words, and what to do about it. */
export const problemText = (problem: Problem): { readonly title: string; readonly fix: string } => {
  switch (problem.reason) {
    case 'unreachable':
      return {
        title: "Couldn't reach the server",
        fix: [
          'Check the address, and that this phone is online and on the same network or tailnet as the server.',
          problem.https === undefined
            ? undefined
            : 'If it is, the server’s certificate may not be trusted by this phone.',
          problem.https === 'certificate-or-http'
            ? 'If the server serves plain HTTP, enter the address starting with http://.'
            : undefined,
        ]
          .filter((line) => line !== undefined)
          .join(' '),
      };
    case 'downgrade':
      return {
        title: 'The server redirected to an unencrypted address',
        fix: "It sent this secure connection to plain HTTP, so the check stopped before following. Enter the server's HTTPS address, or ask its administrator to fix the redirect.",
      };
    case 'forbidden-http':
      return {
        title: 'The server redirected to a public plain-HTTP address',
        fix: "Plain HTTP is allowed only on local, private and tailnet addresses. Enter the server's HTTPS address.",
      };
    case 'moved':
      return {
        title: 'The server redirected somewhere the app can’t use',
        fix: "Enter the address the Multica API is served at. Installations under a sub-path aren't supported.",
      };
    case 'too-many-redirects':
      return {
        title: 'The server redirected too many times',
        fix: 'Ask its administrator to fix the redirects, or enter the final address.',
      };
    case 'not-multica':
      return {
        title: "This isn't a Multica server",
        fix: "The address answered, but not as the Multica API. Check that it's the API address, not the web app's.",
      };
    case 'not-ready':
      return {
        title: "Multica isn't ready yet",
        fix: 'The server is starting or can’t reach its database. Try again in a moment.',
      };
    case 'timed-out':
      return tookTooLong;
    case 'app-error':
      return {
        title: 'The check stopped unexpectedly',
        fix: "Something went wrong in the app, so this server wasn't checked. Nothing was saved. Try again, or close the app and open it again if this keeps happening.",
      };
  }
};

/** The version a checked server reports, or that it reports none. */
export const versionText = ({ version }: Checked) =>
  Option.match(version, {
    onNone: () => 'Multica, version not reported',
    onSome: (reported) => `Multica ${reported}`,
  });

/** What a passed check found out at each step. */
export const passedFacts = (checked: Checked): { readonly [S in StepId]?: string } => ({
  secure: checked.root.scheme === 'https' ? 'Encrypted with HTTPS' : 'Plain HTTP',
  identify: versionText(checked),
});

/** What the failed step saw, where the cause above the checks does not already say it. */
export const failedFact = (problem: Problem) =>
  problem.step === 'reach' && problem.reason !== 'app-error'
    ? 'No answer from the server'
    : undefined;

export const notSaved = {
  title: "Couldn't save the server",
  cloud: "This phone couldn't store your choice. Nothing was changed.",
  checked: "The check passed, but this phone couldn't store the address. Nothing was changed.",
};

export const notEncryptedText = {
  title: "This connection isn't encrypted",
  body: 'Anyone on the network between this phone and the server could read what you send, sign-in included. Continue only on a network you trust, such as your tailnet.',
};
