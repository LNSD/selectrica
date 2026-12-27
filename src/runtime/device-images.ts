import { Effect, Layer, Option } from 'effect';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { randomHex } from '../client/transport';
import { besideLogo, ImageFiles } from '../services/environment/image-files';
import { StorageFailure } from '../services/environment/record';

/** The folder of every logo and picture. A later layout takes another name, as a record takes another version. */
const root = 'logos-1';

/** The start of a folder still being written. A finished one is named without it. */
const unfinished = 'new-';

// Android keeps no backup of the app. iOS backs its documents up and Expo offers no way to exclude a file, so there the
// images are in the caches, which are not backed up; one the system clears is loaded again after the next refresh.
const base = () => (Platform.OS === 'ios' ? Paths.cache : Paths.document);

const directory = (folder: string) =>
  new Directory(base(), root, ...(folder === '' ? [] : [folder]));

const attempt = <A>(run: () => A) =>
  Effect.try({ try: run, catch: (cause) => new StorageFailure({ cause }) });

const foldersIn = (parent: Directory) =>
  parent.exists ? parent.list().filter((item) => item instanceof Directory) : [];

/** The folder's own images, one of which is whole: all in it but the pictures kept beside a workspace's logo. */
const imagesOf = (folder: string) =>
  foldersIn(directory(folder)).filter(({ name }) => !besideLogo.includes(name));

const discard = (folder: Directory) => {
  if (folder.exists) folder.delete();
};

// One finished image is a folder of two files. The folder takes its final name once both are whole.
const imageIn = (folder: Directory) => new File(folder, 'image');
const addressIn = (folder: Directory) => new File(folder, 'address');

/**
 * Workspace logos and the pictures of agents and squads as files in the app's private storage, over `expo-file-system`.
 */
export const layer = Layer.succeed(ImageFiles, {
  get: (folder) =>
    attempt(() => {
      for (const kept of imagesOf(folder)) {
        const image = imageIn(kept);
        if (!kept.name.startsWith(unfinished) && image.exists)
          return Option.some({ address: addressIn(kept).textSync(), uri: image.uri });
      }
      return Option.none();
    }).pipe(Effect.withSpan('logo-files.get')),
  set: (folder, address, image) =>
    Effect.flatMap(randomHex, (name) =>
      attempt(() => {
        const parent = directory(folder);
        const earlier = imagesOf(folder);
        const added = new Directory(parent, unfinished + name);
        try {
          added.create({ intermediates: true });
          imageIn(added).writeSync(image);
          addressIn(added).writeSync(address);
          added.rename(name);
        } catch (cause) {
          discard(added);
          throw cause;
        }
        for (const kept of earlier) discard(kept);
        return { address, uri: imageIn(new Directory(parent, name)).uri };
      }),
    ).pipe(Effect.withSpan('logo-files.set')),
  removeImage: (folder) =>
    attempt(() => {
      for (const kept of imagesOf(folder)) discard(kept);
    }).pipe(Effect.withSpan('logo-files.remove-image')),
  remove: (folder) =>
    attempt(() => discard(directory(folder))).pipe(Effect.withSpan('logo-files.remove')),
  folders: (folder) => attempt(() => foldersIn(directory(folder)).map(({ name }) => name)),
});
