import { Option, Result, Schema } from 'effect';
import { parseUrl, rootText } from './api-root';
import { tolerantOptional } from './tolerant';

// Read in `server/internal/handler/file.go`, `attachment_thumbnail.go` and `server/cmd/server/router.go` at Multica v0.15.0
// (`2e230d5e40549caa4ccafa71fb444274dfaccfbd`) and v0.19.2 (`88c2c27dfcafa429ed3a039a801a4921a18b630f`).

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

/**
 * The server-issued ID of a file. It is a UUID and nothing else, as the app puts it in the path of a request that carries
 * the sign-in.
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const FileId = Schema.String.pipe(
  Schema.check(Schema.isPattern(new RegExp(`^${uuid}$`))),
  Schema.brand('FileId'),
);
export type FileId = typeof FileId.Type;

/**
 * A file of a message. Its addresses are not read: the app makes its own from the ID (`fileImageLoad`).
 *
 * @server present by Multica v0.15.0, unconfirmed (no release before it was searched)
 */
export const MessageFile = Schema.Struct({
  id: FileId,
  filename: tolerantOptional(Schema.String),
  content_type: tolerantOptional(Schema.String),
  /** The size an image is shown at, absent for an older upload. */
  width: tolerantOptional(Schema.Number),
  height: tolerantOptional(Schema.Number),
  /** There for a large image, of which the server also has a smaller copy. */
  thumbnail_url: tolerantOptional(Schema.String),
});

const filePath = new RegExp(`^/api/attachments/(${uuid})/download$`, 'i');

/**
 * The file that an address in a text names on the server at `serverUrl`, undefined while that is not known; none for an address on any other host, whatever its
 * path. Only the ID is taken from it: nothing is ever sent to an address someone wrote.
 */
export const fileAt = (serverUrl: string | undefined, address: string): Option.Option<FileId> => {
  const isPath = address.startsWith('/') && !address.startsWith('//');
  const path = isPath
    ? address
    : Option.getOrUndefined(
        Option.map(
          Option.filter(Result.getSuccess(parseUrl(address)), ({ root }) =>
            Option.exists(
              Result.getSuccess(parseUrl(serverUrl ?? '')),
              (server) => rootText(server.root) === rootText(root),
            ),
          ),
          (parsed) => parsed.path,
        ),
      );
  const id = path === undefined ? undefined : filePath.exec(path)?.[1];
  return id === undefined ? Option.none() : Option.some(FileId.make(id.toLowerCase()));
};
