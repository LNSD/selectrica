import { Waiting } from '../../design/busy';
import { Replace } from '../replace';
import { signingOutText } from '../sign-in/messages';

/** In place of an account that is gone: its sign-out while this screen runs it, else sign-in. */
export const SigningOutOrGone = ({ signingOut }: { readonly signingOut: boolean }) =>
  signingOut ? <Waiting mode="area" text={signingOutText} /> : <Replace to="SignIn" />;
