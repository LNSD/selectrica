// The parts of the replies of `multica` and `gh`, and of the kept files, that the collector uses. A reply that lacks
// one of them stops the collection: a renamed field must never turn into a zero.
import { Schema } from 'effect';

/** Both tools leave an empty field out, or send null. */
const maybe = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema));
const list = <S extends Schema.Top>(schema: S) => Schema.Array(schema);

const Time = Schema.String.check(
  Schema.makeFilter((text) => !Number.isNaN(Date.parse(text)) || 'expected a time'),
);

export const Agents = list(Schema.Struct({ id: Schema.String, name: Schema.String }));

export const IssuePage = Schema.Struct({
  has_more: Schema.Boolean,
  issues: list(
    Schema.Struct({
      identifier: Schema.String,
      labels: maybe(list(Schema.Struct({ name: Schema.String }))),
      created_at: Time,
      last_activity_at: maybe(Time),
    }),
  ),
});

/** Never optional: without the text, a bug would count as one that names no merge. */
export const IssueText = Schema.Struct({ description: Schema.NullOr(Schema.String) });

export const LinkedPulls = Schema.Struct({
  pull_requests: maybe(
    list(
      Schema.Struct({
        number: Schema.Int,
        repo_owner: Schema.String,
        repo_name: Schema.String,
        merged_at: maybe(Time),
      }),
    ),
  ),
});

const RunReply = Schema.Struct({
  id: Schema.String,
  agent_id: Schema.String,
  status: Schema.String,
  created_at: Time,
  started_at: maybe(Time),
  completed_at: maybe(Time),
  work_dir: maybe(Schema.String),
  usage: maybe(
    list(
      Schema.Struct({
        model: Schema.String,
        input_tokens: Schema.Finite,
        output_tokens: Schema.Finite,
        cache_read_tokens: Schema.Finite,
        cache_write_tokens: Schema.Finite,
      }),
    ),
  ),
});
export type RunReply = typeof RunReply.Type;
export const Runs = list(RunReply);

export const RunMessages = list(
  Schema.Struct({
    type: Schema.String,
    created_at: Time,
    call_id: maybe(Schema.String),
    input: maybe(Schema.Unknown),
  }),
);

const Comment = Schema.Struct({
  author_id: maybe(Schema.String),
  content: Schema.String,
  created_at: Time,
  source_task_id: maybe(Schema.String),
});
export type Comment = typeof Comment.Type;
export const Comments = list(Comment);

export const StatusChanges = list(
  Schema.Struct({ created_at: Time, details: Schema.Struct({ from: maybe(Schema.String) }) }),
);

export const IssueUsage = Schema.Struct({
  cost_usd_ticks: Schema.Finite,
  uncosted_input_tokens: Schema.Finite,
  uncosted_output_tokens: Schema.Finite,
  uncosted_cache_read_tokens: Schema.Finite,
  uncosted_cache_write_tokens: Schema.Finite,
  unreported_task_count: Schema.Finite,
});

export const MergedPulls = list(
  Schema.Struct({ number: Schema.Int, createdAt: Time, mergedAt: Time }),
);

export const FilePages = list(list(Schema.Struct({ filename: Schema.String })));
export const FileNames = list(Schema.String);

const TreeEntry = Schema.Struct({
  path: Schema.String,
  mode: Schema.String,
  type: Schema.String,
  sha: Schema.String,
});
export const Tree = Schema.Struct({ truncated: Schema.Boolean, tree: list(TreeEntry) });
export const TreeEntries = list(TreeEntry);

/** When each tool call of a run started and ended, and whether one of them needed an emulator. */
export const RunCalls = Schema.Struct({
  calls: list(Schema.Tuple([Schema.Finite, Schema.NullOr(Schema.Finite)])),
  usedAndroid: Schema.Boolean,
});
export type RunCalls = typeof RunCalls.Type;

const leaseFields = { at: Time, worktree: Schema.String, leaseId: Schema.String };
export const LeaseEvent = Schema.Union([
  Schema.Struct({
    ...leaseFields,
    message: Schema.Literal('lease granted'),
    waitedMs: Schema.Finite,
  }),
  Schema.Struct({
    ...leaseFields,
    message: Schema.Literal('lease released'),
    heldMs: Schema.Finite,
  }),
]);
export type LeaseEvent = typeof LeaseEvent.Type;
export const isLeaseMessage = Schema.is(Schema.Literals(['lease granted', 'lease released']));
/** Any line of the runner's log. Only a lease event is read further. */
export const LogLine = Schema.Struct({ at: Time, message: Schema.optional(Schema.Unknown) });

export const RunnerArchive = Schema.Struct({
  events: list(LeaseEvent),
  coverage: list(Schema.Struct({ from: Time, to: Time })),
});
export type RunnerArchive = typeof RunnerArchive.Type;
