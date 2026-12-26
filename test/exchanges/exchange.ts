import { Schema } from 'effect';

/** The credential a recorded request was sent under, by kind; the credential itself is never stored. */
export const CredentialKind = Schema.Literals([
  'none',
  'sign-in token',
  'mul_ token',
  'invalid mul_ token',
]);

/** One recorded exchange, stored as `fixtures/<tag>/<outcome>.json` (adr-006 decisions 4 and 13). */
export const Exchange = Schema.Struct({
  outcome: Schema.String,
  release: Schema.Struct({ tag: Schema.String, sha: Schema.String }),
  /** The backend image, by the digest the engine reported, and the run's server settings. */
  server: Schema.Struct({ image: Schema.String, settings: Schema.String }),
  recordedAt: Schema.String,
  /** What the client's request was built from. */
  inputs: Schema.Struct({
    os: Schema.Literals(['ios', 'android']),
    credential: CredentialKind,
    /** The triggering action, for an outcome that needs one. */
    action: Schema.optionalKey(Schema.String),
    /** The workspace a request inside one names, by `X-Workspace-ID` or, for its members, in the path. */
    workspace: Schema.optionalKey(Schema.String),
  }),
  request: Schema.Struct({
    method: Schema.String,
    path: Schema.String,
    query: Schema.String,
    /** Only the compared headers the request carried, lower-cased. */
    headers: Schema.Record(Schema.String, Schema.String),
  }),
  response: Schema.Struct({
    status: Schema.Number,
    contentType: Schema.String,
    /** The cursor of the next page, on a route that answers in pages and has one. */
    next: Schema.optionalKey(Schema.String),
    body: Schema.Unknown,
  }),
});
export type Exchange = typeof Exchange.Type;

/** Whether a reply is an image, whose body is stored in Base64. */
export const isImage = (contentType: string) => contentType.startsWith('image/');
