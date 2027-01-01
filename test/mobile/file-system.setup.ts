// The phone's private files, which vitest-native does not replace: the part of `expo-file-system` the app uses, over an
// in-memory tree emptied before each test, so the app's own image store runs over it. As on the phone, removing or
// renaming what is not there fails.
import { beforeEach, vi } from 'vitest';

type Content = string | Uint8Array;

const { files, folders } = vi.hoisted(() => ({
  files: new Map<string, Content>(),
  folders: new Set<string>(),
}));

/** Every file on the phone, by its URI. */
export const phoneFiles: ReadonlyMap<string, Content> = files;
/** Puts a file there as another app would, with its folder. */
export const putOnPhone = (uri: string, content: Content) => {
  folders.add(uri.slice(0, uri.lastIndexOf('/')));
  files.set(uri, content);
};

vi.mock('expo-file-system', () => {
  const uriOf = (parts: ReadonlyArray<string | { readonly uri: string }>) =>
    parts.map((part) => (typeof part === 'string' ? part : part.uri).replace(/\/$/, '')).join('/');

  class File {
    uri: string;
    constructor(...parts: ReadonlyArray<string | { readonly uri: string }>) {
      this.uri = uriOf(parts);
    }
    get exists() {
      return files.has(this.uri);
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get size() {
      return files.get(this.uri)?.length ?? 0;
    }
    async bytes() {
      const content = files.get(this.uri);
      if (content === undefined) throw new Error('no file here');
      return typeof content === 'string' ? new TextEncoder().encode(content) : content;
    }
    delete() {
      if (!files.delete(this.uri)) throw new Error('nothing to remove');
    }
    moveSync(folder: { readonly uri: string }) {
      const content = files.get(this.uri);
      if (content === undefined || !folders.has(folder.uri)) throw new Error('nothing to move');
      files.delete(this.uri);
      this.uri = uriOf([folder, this.name]);
      files.set(this.uri, content);
    }
    textSync() {
      const content = files.get(this.uri);
      if (typeof content !== 'string') throw new Error('no text file here');
      return content;
    }
    writeSync(content: Content) {
      if (!folders.has(this.uri.slice(0, this.uri.lastIndexOf('/')))) throw new Error('no folder');
      files.set(this.uri, content);
    }
  }

  class Directory {
    uri: string;
    constructor(...parts: ReadonlyArray<string | { readonly uri: string }>) {
      this.uri = uriOf(parts);
    }
    get name() {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }
    get exists() {
      return folders.has(this.uri);
    }
    create() {
      const parts = this.uri.split('/');
      for (let end = 4; end <= parts.length; end += 1) folders.add(parts.slice(0, end).join('/'));
    }
    list() {
      const inside = (uri: string) => uri.slice(0, uri.lastIndexOf('/')) === this.uri;
      return [
        ...[...folders].filter(inside).map((uri) => new Directory(uri)),
        ...[...files.keys()].filter(inside).map((uri) => new File(uri)),
      ];
    }
    rename(name: string) {
      if (!this.exists) throw new Error('nothing to rename');
      const from = this.uri;
      this.uri = `${from.slice(0, from.lastIndexOf('/'))}/${name}`;
      for (const uri of [...folders].filter((uri) => uri === from || uri.startsWith(`${from}/`))) {
        folders.delete(uri);
        folders.add(this.uri + uri.slice(from.length));
      }
      for (const [uri, content] of [...files].filter(([uri]) => uri.startsWith(`${from}/`))) {
        files.delete(uri);
        files.set(this.uri + uri.slice(from.length), content);
      }
    }
    delete() {
      if (!this.exists) throw new Error('nothing to remove');
      for (const uri of [...folders])
        if (uri === this.uri || uri.startsWith(`${this.uri}/`)) folders.delete(uri);
      for (const uri of [...files.keys()]) if (uri.startsWith(`${this.uri}/`)) files.delete(uri);
    }
  }

  const Paths = {
    document: new Directory('file:///documents'),
    cache: new Directory('file:///caches'),
  };
  return { File, Directory, Paths };
});

beforeEach(() => {
  files.clear();
  folders.clear();
});
