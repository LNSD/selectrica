import type { SignInKind } from '../../services/environment/environments';

// The words of the Account screen, in one place so a later change can revise them at once.

export const signedInText = 'Signed in';
export const signInKindText: { readonly [K in SignInKind]: string } = {
  session: 'An emailed code',
  token: 'A personal access token',
};
export const detailLabels = {
  signedInWith: 'Signed in with',
  github: 'GitHub',
  joined: 'Joined',
} as const;
export const aboutPersonTitle = 'What agents are told about you';
