import { Effect, Schema, type SchemaIssue } from 'effect';
import * as HttpClientError from 'effect/http/HttpClientError';

/** How many places of one decode failure are named; the rest are only counted. */
const locationLimit = 5;

// A key is named only when the schema declares it: any other was written by whoever sent the value.
const segment = (key: PropertyKey, declared: ReadonlySet<PropertyKey>) =>
  typeof key === 'number' || declared.has(key) ? String(key) : '*';

const noKeys: ReadonlySet<PropertyKey> = new Set();

/** Each place an issue names, as `$.user.id:MissingKey`: where in the value, and what kind of mismatch. */
const places = (issue: SchemaIssue.Issue, at = '$', declared = noKeys): ReadonlyArray<string> => {
  switch (issue._tag) {
    case 'Pointer':
      return places(
        issue.issue,
        [at, ...issue.path.map((key) => segment(key, declared))].join('.'),
      );
    case 'Composite': {
      const keys =
        issue.ast._tag === 'Objects'
          ? new Set(issue.ast.propertySignatures.map(({ name }) => name))
          : noKeys;
      return issue.issues.flatMap((each) => places(each, at, keys));
    }
    case 'Encoding':
    case 'Filter':
      return places(issue.issue, at);
    case 'AnyOf':
      return issue.issues.length > 0
        ? issue.issues.flatMap((each) => places(each, at))
        : [`${at}:AnyOf`];
    default:
      return [`${at}:${issue._tag}`];
  }
};

/**
 * Records on the current span why a value from outside could not be used, before the error is translated for the user
 * and its cause is lost. It names the error's kind and, for a value that did not decode, where and how it differed
 * from the schema. The rejected value, an undeclared key and the parser's message are never recorded.
 */
export const recordRejection = (error: unknown): Effect.Effect<void> => {
  if (HttpClientError.isHttpClientError(error))
    return Effect.annotateCurrentSpan('rejection', error.reason._tag);
  if (!Schema.isSchemaError(error)) return Effect.void;
  const all = [...new Set(places(error.issue))];
  return Effect.annotateCurrentSpan({
    rejection: 'SchemaError',
    'rejection.places': all.slice(0, locationLimit).join(' '),
    'rejection.count': all.length,
  });
};
