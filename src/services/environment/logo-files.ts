import { Context, Effect, Layer, Option } from 'effect';
import type { StorageFailure } from './record';

/** A workspace's logo as the phone holds it: the address it was loaded from, and the image file a screen draws. */
export interface HeldLogo {
  readonly address: string;
  readonly uri: string;
}

/**
 * The phone's files for workspace logos, its third store beside app storage and the protected one, and outside backup
 * like them (adr-019 decision 7). A folder is a relative path whose names `folderName` made. It holds one logo, or the
 * folders of the workspaces, accounts or servers under it.
 */
export class LogoFiles extends Context.Service<
  LogoFiles,
  {
    /** The logo in a folder; none when there is none or its image file is gone. */
    readonly get: (folder: string) => Effect.Effect<Option.Option<HeldLogo>, StorageFailure>;
    /**
     * Keeps an image with its address in place of the folder's logo. An interruption leaves the earlier pair or the
     * new one, never a mix. Each image gets a file name of its own, so no screen draws a cached earlier one.
     */
    readonly set: (
      folder: string,
      address: string,
      image: Uint8Array,
    ) => Effect.Effect<HeldLogo, StorageFailure>;
    /** Removes a folder and everything in it. */
    readonly remove: (folder: string) => Effect.Effect<void, StorageFailure>;
    /** The names of the folders directly in a folder; the top one is `''`. */
    readonly folders: (folder: string) => Effect.Effect<ReadonlyArray<string>, StorageFailure>;
  }
>()('environment/LogoFiles') {}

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

export const layerMemory = Layer.sync(LogoFiles, () => {
  const logos = new Map<string, HeldLogo>();
  let made = 0;
  const within = (folder: string) => (path: string) =>
    folder === '' || path === folder || path.startsWith(`${folder}/`);
  return LogoFiles.of({
    get: (folder) => Effect.sync(() => Option.fromUndefinedOr(logos.get(folder))),
    set: (folder, address) =>
      Effect.sync(() => {
        made += 1;
        const logo = { address, uri: `memory:${folder}/${made}` };
        logos.set(folder, logo);
        return logo;
      }),
    remove: (folder) =>
      Effect.sync(() => {
        for (const path of [...logos.keys()].filter(within(folder))) logos.delete(path);
      }),
    folders: (folder) =>
      Effect.sync(() => {
        const depth = folder === '' ? 0 : folder.split('/').length;
        const names = [...logos.keys()]
          .filter((path) => path !== folder && within(folder)(path))
          .flatMap((path) => path.split('/')[depth] ?? []);
        return [...new Set(names)];
      }),
  });
});
