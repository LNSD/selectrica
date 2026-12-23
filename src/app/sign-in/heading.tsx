import { Message } from '../../design/message';
import { Text } from '../../design/text';
import { notEncryptedText } from '../setup/messages';
import { signInTo } from './messages';

/** Names the server a sign-in goes to, and warns when what is sent there is not encrypted. */
export const ServerHeading = ({ url }: { readonly url: string }) => (
  <>
    <Text variant="heading">{signInTo(url)}</Text>
    {url.startsWith('http:') ? (
      <Message kind="warning" title={notEncryptedText.title} body={notEncryptedText.body} />
    ) : null}
  </>
);
