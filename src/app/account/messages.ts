import type { SignInKind } from '../../services/environment/environments';

// The words of the Account screen, in one place so a later change can revise them at once.

export const signInTitle = 'Sign-in';
export const signedInText = 'Signed in';
export const signInKindText: { readonly [K in SignInKind]: string } = {
  session: 'With an emailed code',
  token: 'With a personal access token',
};
export const detailsTitle = 'Details';
export const detailLabels = { github: 'GitHub', joined: 'Joined' } as const;
export const aboutPersonTitle = 'What agents are told about you';
