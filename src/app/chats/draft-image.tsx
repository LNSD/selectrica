import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ImageCard } from '../../design/image-card';
import { space } from '../../design/space';
import type { ImageUpload } from '../../services/chat-uploads';
import { type DraftImage, isUploaded, type UploadedImage } from '../../services/draft-image';
import type { PlaceId } from '../../services/workspace-list';
import type { Problem } from './composer';
import { copyInMessage } from './images';
import {
  cancelUploadLabel,
  imageNeedsTextText,
  imageProblemText,
  removeImageLabel,
  tryImageAgainLabel,
  unnamedImage,
  uploadingImageText,
} from './messages';
import { useImage } from './view';

interface Changes {
  readonly removeImage: () => void;
  readonly cancelUpload: () => void;
}

interface Shown extends Changes {
  readonly place: PlaceId;
  readonly image: DraftImage;
  readonly upload: ImageUpload;
  readonly disabled: boolean;
}

/** The image of a message being written, from its copy on the phone or, once that is gone, from the server. */
export const DraftImageCard = (shown: Shown) =>
  isUploaded(shown.image) ? (
    <FromServer {...shown} image={shown.image} />
  ) : (
    <Card key={shown.image.uri} {...shown} uri={shown.image.uri} />
  );

const FromServer = (shown: Shown & { readonly image: UploadedImage }) => {
  const { now } = useImage(shown.place, shown.image.id, copyInMessage(shown.image));
  return <Card key={shown.image.id} {...shown} uri={now.is === 'loaded' ? now.uri : undefined} />;
};

const Card = ({
  image,
  upload,
  uri,
  disabled,
  removeImage,
  cancelUpload,
}: Shown & { readonly uri: string | undefined }) => {
  const [isBroken, setIsBroken] = useState(false);
  return (
    <View style={styles.room}>
      <ImageCard
        uri={isBroken ? undefined : uri}
        name={image.name || unnamedImage}
        removeLabel={removeImageLabel}
        upload={
          upload.is === 'uploading'
            ? { text: uploadingImageText, cancelLabel: cancelUploadLabel, onCancel: cancelUpload }
            : undefined
        }
        disabled={disabled}
        onRemove={removeImage}
        onBroken={() => setIsBroken(true)}
      />
    </View>
  );
};

/**
 * What a field says went wrong: with its image, and with the last send of its message, `ofMessage`. That the message may
 * have been sent is never hidden by its image. Only an upload tried since a refusal takes the refusal's place.
 */
export const withImageProblem = (
  upload: ImageUpload,
  send: () => void,
  ofMessage: Problem | undefined,
): Problem | undefined => {
  const text = imageProblemText(upload);
  if (text === undefined) return ofMessage;
  const isTried = upload.is === 'cancelled' || upload.is === 'failed';
  // Sending again uploads it again.
  const again = isTried
    ? [{ label: tryImageAgainLabel, onPress: send, sends: 'asks-server-first' as const }]
    : [];
  if (ofMessage === undefined || (isTried && ofMessage.actions === undefined))
    return { kind: upload.is === 'cancelled' ? 'settled' : 'error', text, actions: again };
  return {
    kind: 'error',
    text: `${text} ${ofMessage.text}`,
    actions: [...again, ...(ofMessage.actions ?? [])],
  };
};

/** Why Send is off with an image and no words. */
export const imageHint = (image: DraftImage | undefined, text: string) =>
  image !== undefined && text.trim() === '' ? imageNeedsTextText : undefined;

const styles = StyleSheet.create({
  room: { paddingTop: space[2], paddingHorizontal: space[2] },
});
