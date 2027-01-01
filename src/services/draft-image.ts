import { Schema } from 'effect';
import { FileId, type MessageFile } from '../client/files';
import { isUnreadable, type UnreadableItem } from '../client/tolerant';
import { type KeptFile, keepFile } from './chat-transcripts';

/** An image the person picked, as its copy on the phone, which goes with the app. */
const PickedImage = Schema.Struct({
  uri: Schema.String,
  name: Schema.String,
  /** Its media type. */
  type: Schema.String,
});
export type PickedImage = typeof PickedImage.Type;

/** An image the server has. A message that is sent again must name the same one, or the server takes it for another. */
export const UploadedImage = Schema.Struct({
  id: FileId,
  name: Schema.String,
  size: Schema.optionalKey(Schema.Struct({ width: Schema.Number, height: Schema.Number })),
  hasSmaller: Schema.Boolean,
});
export type UploadedImage = typeof UploadedImage.Type;

/** The image of a message being written. */
export const DraftImage = Schema.Union([UploadedImage, PickedImage]);
export type DraftImage = typeof DraftImage.Type;

export const isUploaded = (image: DraftImage): image is UploadedImage => 'id' in image;

/** The part of a record of what is unsent that holds its image: nothing until the server has the image. */
export const toStoredImage = (image: DraftImage | undefined): { readonly image?: UploadedImage } =>
  image !== undefined && isUploaded(image) ? { image } : {};

const isSent = (file: KeptFile | UnreadableItem): file is KeptFile => !isUnreadable(file);

const uploadedFrom = (
  { id, size, hasSmaller }: NonNullable<KeptFile['image']>,
  name: string,
): UploadedImage => ({ id, name, hasSmaller, ...(size !== undefined && { size }) });

/** The first image among the files of a message that came back. */
export const imageAmong = (
  files: ReadonlyArray<KeptFile | UnreadableItem>,
): UploadedImage | undefined => {
  const file = files.filter(isSent).find(({ image }) => image !== undefined);
  return file?.image && uploadedFrom(file.image, file.name);
};

/** `picked` once the server has it as `file`. */
export const uploadedAs = ({ name }: PickedImage, file: typeof MessageFile.Type): UploadedImage =>
  uploadedFrom(keepFile(file).image ?? { id: file.id, size: undefined, hasSmaller: false }, name);

/** It as a file of the message it goes with. */
export const filesOf = (image: DraftImage | undefined): ReadonlyArray<KeptFile> => {
  if (image === undefined || !isUploaded(image)) return [];
  const { id, name, size, hasSmaller } = image;
  return [{ id, name, image: { id, size, hasSmaller } }];
};

const keyOf = (image: DraftImage | undefined) =>
  image === undefined || isUploaded(image) ? image?.id : image.uri;
/** Whether two messages hold the same image, or none. */
export const isSameImage = (a: DraftImage | undefined, b: DraftImage | undefined) =>
  keyOf(a) === keyOf(b);
