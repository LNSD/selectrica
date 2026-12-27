import { Context, Effect, Layer, Option } from 'effect';
import type { StorageFailure } from './record';

/** An image as the phone holds it: the address it was loaded from, and the file a screen draws. */
export interface HeldImage {
  readonly address: string;
  readonly uri: string;
}

/**
 * The folder beside a workspace's logo that holds its agents' pictures (adr-020 decision 9), so whatever removes the
 * workspace's folder removes them too.
 */
export const picturesFolder = 'agents';
/** The same for its squads' pictures. */
export const squadPicturesFolder = 'squads';

/** What is in a workspace's folder beside its own logo, and so is no image of the workspace. */
export const besideLogo: ReadonlyArray<string> = [picturesFolder, squadPicturesFolder];

/**
 * The folder beside an account's workspaces that holds the person's own picture (adr-019 decision 13), so whatever
 * removes the account's folder removes it too. `folderName` makes no such name, so no workspace's folder is ever it.
 */
export const personFolder = '_person';

/**
 * The phone's files for workspace logos, the pictures of agents and squads and the person's own, its third store beside
 * app storage and the protected one, and outside backup like them (adr-019 decision 7). A folder is a relative path
 * whose names are in `besideLogo`, `personFolder` or made by `folderName`. It holds one image at most, and the folders
 * of the agents, squads, workspaces, accounts or servers under it.
 */
export class ImageFiles extends Context.Service<
  ImageFiles,
  {
    /** The image in a folder; none when there is none or its file is gone. */
    readonly get: (folder: string) => Effect.Effect<Option.Option<HeldImage>, StorageFailure>;
    /**
     * Keeps an image with its address in place of the folder's earlier one. An interruption leaves the earlier pair or the
     * new one, never a mix. Each image gets a file name of its own, so no screen draws a cached earlier one.
     */
    readonly set: (
      folder: string,
      address: string,
      image: Uint8Array,
    ) => Effect.Effect<HeldImage, StorageFailure>;
    /** Removes a folder's image and leaves the folders under it. */
    readonly removeImage: (folder: string) => Effect.Effect<void, StorageFailure>;
    /** Removes a folder and everything in it. */
    readonly remove: (folder: string) => Effect.Effect<void, StorageFailure>;
    /** The names of the folders directly in a folder; the top one is `''`. */
    readonly folders: (folder: string) => Effect.Effect<ReadonlyArray<string>, StorageFailure>;
  }
>()('environment/ImageFiles') {}

/**
 * An ID as a folder's name. A server issued it, so anything but a letter, a digit or `-` is written as its code: no ID
 * can lead out of its folder. Two IDs never share a name.
 */
export const folderName = (id: string) =>
  id.replace(/[^A-Za-z0-9-]/gu, (character) => `_${character.codePointAt(0)?.toString(16)}_`);

/** The ID a folder's name was made from. */
export const idOfFolder = (name: string) =>
  name.replace(/_([0-9a-f]+)_/g, (_, code: string) =>
    String.fromCodePoint(Number.parseInt(code, 16)),
  );

export const layerMemory = Layer.sync(ImageFiles, () => {
  const images = new Map<string, HeldImage>();
  let made = 0;
  const within = (folder: string) => (path: string) =>
    folder === '' || path === folder || path.startsWith(`${folder}/`);
  return ImageFiles.of({
    get: (folder) => Effect.sync(() => Option.fromUndefinedOr(images.get(folder))),
    set: (folder, address) =>
      Effect.sync(() => {
        made += 1;
        const image = { address, uri: `memory:${folder}/${made}` };
        images.set(folder, image);
        return image;
      }),
    removeImage: (folder) => Effect.sync(() => images.delete(folder)),
    remove: (folder) =>
      Effect.sync(() => {
        for (const path of [...images.keys()].filter(within(folder))) images.delete(path);
      }),
    folders: (folder) =>
      Effect.sync(() => {
        const depth = folder === '' ? 0 : folder.split('/').length;
        const names = [...images.keys()]
          .filter((path) => path !== folder && within(folder)(path))
          .flatMap((path) => path.split('/')[depth] ?? []);
        return [...new Set(names)];
      }),
  });
});
