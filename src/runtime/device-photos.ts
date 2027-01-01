import { Effect, Layer, Option } from 'effect';
import { Directory, File, Paths } from 'expo-file-system';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { PhonePhotos, PhotoUnreadable } from '../services/environment/phone-photos';

/** Where the app keeps its copies: a folder it names itself. The system can clear it, and no backup holds it. */
const copies = () => new Directory(Paths.cache, 'picked-images');

const unreadable = () => new PhotoUnreadable();
/** Leaves what failed in the log, without the cause, which may name the file. */
const logged =
  (what: string) =>
  <A>(run: Effect.Effect<A, PhotoUnreadable>) =>
    Effect.tapError(run, () => Effect.logWarning(what));
/** For a copy that is not needed any more. One that stays is removed as the app next starts. */
const removed = (run: () => void) =>
  Effect.try({ try: run, catch: unreadable }).pipe(
    Effect.catch(() => Effect.logWarning('copy of a picked image not removed')),
  );

/** The system's photo picker, over `expo-image-picker`. */
export const layer = Layer.succeed(PhonePhotos, {
  pick: Effect.tryPromise({
    // At full quality the copy is the image as it is, a moving one included.
    try: () => launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }),
    catch: unreadable,
  }).pipe(
    logged('photo picker failed'),
    Effect.flatMap(({ assets }) => {
      const picked = assets?.[0];
      if (picked === undefined) return Effect.succeedNone;
      const { uri, fileName, mimeType } = picked;
      return Effect.try({
        try: () => {
          const file = new File(uri);
          const folder = copies();
          folder.create({ intermediates: true, idempotent: true });
          // It then has the URI of its new place.
          file.moveSync(folder);
          return Option.some({
            uri: file.uri,
            name: fileName || file.name,
            type: mimeType ?? '',
            bytes: file.size,
          });
        },
        catch: unreadable,
      }).pipe(logged('picked image not kept'));
    }),
  ),
  read: (uri) =>
    Effect.tryPromise({ try: () => new File(uri).bytes(), catch: unreadable }).pipe(
      logged('picked image not read'),
    ),
  remove: (uri) =>
    removed(() => {
      const file = new File(uri);
      if (file.exists) file.delete();
    }),
  clear: removed(() => {
    const folder = copies();
    if (folder.exists) folder.delete();
  }),
});
