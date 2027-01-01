import type { StaticScreenProps } from '@react-navigation/native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Waiting } from '../../design/busy';
import { MessageNote } from '../../design/chat-message';
import { TextAction } from '../../design/link';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { ZoomableImage } from '../../design/zoomable-image';
import type { KeptImage } from '../../services/chat-transcripts';
import type { PlaceId } from '../../services/workspace-list';
import { SignedIn } from '../signed-in';
import { useChosen } from '../workspace/page';
import { copyInMessage, copyWhole, shownOf } from './images';
import { loadingWholeImageText, unnamedImage, wholeImageFailedText } from './messages';
import { useChatsOf, useImage } from './view';

// Not an interface, which the navigator does not take as parameters.
type Opened = {
  readonly image: KeptImage;
  readonly name: string;
};

/** One image of a conversation by itself, where it can be enlarged. Back returns to the message it is in. */
export default function ChatImage({ route: { params } }: StaticScreenProps<Opened>) {
  return <SignedIn>{() => <Chosen {...params} />}</SignedIn>;
}

const Chosen = (opened: Opened) => {
  const { chosen } = useChosen();
  const { ready } = useChatsOf(chosen?.id);
  return ready === undefined ? null : <OnScreen {...opened} place={ready} />;
};

/** The copy the message shows is there at once, and stays when the image as it was sent does not load. */
const OnScreen = ({ image, name, place }: Opened & { readonly place: PlaceId }) => {
  const { bottom, left, right } = useSafeAreaInsets();
  const small = useImage(place, image.id, copyInMessage(image));
  // The message shows the image as it was sent when the server has no smaller copy to give: there is no more to load then.
  const isWholeInMessage = small.now.is === 'loaded' && small.now.isWhole;
  const large = useImage(
    place,
    image.id,
    isWholeInMessage ? copyInMessage(image) : copyWhole(image),
  );
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const { loadAgain } = large;
  const read = ({ now }: typeof small) =>
    shownOf(now, { isBroken: now.is === 'loaded' && broken.has(now.uri), loadAgain });
  const [asSent, inMessage] = [read(large), read(small)];
  const drawn = asSent.is === 'loaded' ? asSent : inMessage.is === 'loaded' ? inMessage : undefined;
  return (
    <View
      style={[styles.screen, { paddingBottom: bottom, paddingLeft: left, paddingRight: right }]}
    >
      {drawn === undefined ? (
        <View style={styles.middle}>
          {asSent.is === 'failed' ? (
            <>
              <Text color="textSecondary" style={styles.words}>
                {asSent.text}
              </Text>
              {asSent.again && <TextAction {...asSent.again} />}
            </>
          ) : asSent.is === 'loading' ? (
            <Waiting mode="line" text={asSent.text} />
          ) : null}
        </View>
      ) : (
        <>
          <ZoomableImage
            uri={drawn.uri}
            name={name || unnamedImage}
            size={image.size}
            onBroken={() => setBroken((all) => new Set(all).add(drawn.uri))}
          />
          {asSent.is === 'loaded' ? null : (
            <View style={styles.note}>
              {asSent.is === 'loading' ? (
                <Waiting mode="line" text={loadingWholeImageText} />
              ) : (
                <>
                  <MessageNote
                    text={wholeImageFailedText(
                      large.now.is === 'failed' ? large.now.problem : 'not an image',
                    )}
                  />
                  {asSent.again && <TextAction {...asSent.again} />}
                </>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  words: { textAlign: 'center' },
  note: { paddingHorizontal: space[4], paddingBottom: space[2] },
});
