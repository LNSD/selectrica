import { Cause, Clock, Context, Effect, Layer, Option, Schema, Semaphore, Stream } from 'effect';
import type { AccountId } from '../client/account';
import { SkillId } from '../client/skills';
import type { WorkspaceId } from '../client/workspaces';
import { LeftOut } from './agents';
import { Environments } from './environment/environments';
import type { EnvironmentKey, StorageFailure } from './environment/record';
import { roomFor, textLimits } from './skill-room';
import { SkillList } from './skills';
import { WorkspaceChoice } from './workspace';
import { placeKey } from './workspace-list';

/** A skill's content and files, as the server sent them and as the phone keeps them. */
const SkillText = Schema.Struct({
  /** The Markdown an agent is given, front matter included. */
  content: Schema.String,
  /** In the server's order. A file's text is left out when the skill is too long to be kept whole. */
  files: Schema.Array(
    Schema.Struct({ path: Schema.String, content: Schema.Union([Schema.String, LeftOut]) }),
  ),
  /** How many files could not be read. */
  unreadable: Schema.Number,
  loadedAt: Schema.Number,
});
export type SkillText = typeof SkillText.Type;

/** What a workspace keeps of its skills' texts, without the texts: all that is read to decide which one goes. */
const Shelf = Schema.Array(
  Schema.Struct({
    skill: SkillId,
    /** The size of its stored text, 0 with none. */
    bytes: Schema.Number,
    /** When a person last had the skill on screen. */
    openedAt: Schema.Number,
    version: Schema.optionalKey(Schema.Number),
  }),
);
type Shelf = typeof Shelf.Type;
type ShelfEntry = Shelf[number];

/** Whose skills: a workspace, in the life of its data that `generation` names. */
interface ShelfOf {
  readonly environment: EnvironmentKey;
  readonly account: AccountId;
  readonly workspace: WorkspaceId;
  readonly generation: number;
}
/** One skill of a workspace. */
export interface SkillOf extends ShelfOf {
  readonly skill: SkillId;
}

/** What the phone holds of one skill. */
interface SavedText {
  readonly text: SkillText;
  readonly version: Option.Option<number>;
}

/**
 * The content, files and version of the skills a person opened, kept to read offline. Each skill's text is a record of
 * its own, read when its page opens and never at a start. A change for a skill that left the list, or whose data was
 * cleared, is dropped. A failed read or save is logged and costs only the copy.
 */
export class SkillTexts extends Context.Service<
  SkillTexts,
  {
    /** What the phone holds of a skill. */
    readonly saved: (of: SkillOf) => Effect.Effect<Option.Option<SavedText>>;
    /** The skill is on screen, so it is the last to make room for another. */
    readonly shown: (of: SkillOf) => Effect.Effect<void>;
    /** Keeps a skill's text in place of its earlier one, and drops those opened longest ago until all fit. */
    readonly save: (of: SkillOf, text: SkillText) => Effect.Effect<void>;
    /** Keeps the version that goes with the text; none for a skill without one, or whose version is not known. */
    readonly saveVersion: (of: SkillOf, version: Option.Option<number>) => Effect.Effect<void>;
    /** Removes what is kept of a skill the server no longer gives this person. */
    readonly remove: (of: SkillOf) => Effect.Effect<void>;
  }
>()('skills/SkillTexts') {}

const shelfKey = 'skill-texts';
const textKey = 'text';

const sizeOf = (text: SkillText) => new TextEncoder().encode(JSON.stringify(text)).length;

/** The fullest form of a text that may be stored, with its size: whole, else without its files' texts, else none. */
const storable = (text: SkillText) => {
  const forms = [
    text,
    { ...text, files: text.files.map(({ path }) => ({ path, content: LeftOut.make({}) })) },
  ];
  for (const form of forms) {
    const bytes = sizeOf(form);
    if (bytes <= textLimits.one) return Option.some({ form, bytes });
  }
  return Option.none();
};

export const layer = Layer.effect(
  SkillTexts,
  Effect.gen(function* () {
    const environments = yield* Environments;
    const list = yield* SkillList;
    const choice = yield* WorkspaceChoice;
    // One change at a time, each whole: the shelf and the texts are separate records.
    const lock = Semaphore.makeUnsafe(1);

    const stampOf = ({ environment, account, workspace, generation }: ShelfOf) => ({
      environment,
      account: { id: account, workspace, generation },
    });
    const shelfOf = (of: ShelfOf) => environments.records(stampOf(of), Shelf);
    const textOf = (of: SkillOf) => {
      const { environment, account } = stampOf(of);
      return environments.records(
        { environment, account: { ...account, skill: of.skill } },
        SkillText,
      );
    };
    const readShelf = (of: ShelfOf) =>
      Effect.map(
        shelfOf(of).get(shelfKey),
        Option.getOrElse((): Shelf => []),
      );
    const removeText = (of: SkillOf) =>
      Effect.andThen(textOf(of).remove(textKey), textOf(of).removeSetAside(textKey));

    /** Changes one entry, a new one when the shelf has none. */
    const changeEntry = (of: SkillOf, change: (entry: ShelfEntry) => ShelfEntry) =>
      Effect.gen(function* () {
        const shelf = yield* readShelf(of);
        const entry = shelf.find(({ skill }) => skill === of.skill);
        const next = change(entry ?? { skill: of.skill, bytes: 0, openedAt: 0 });
        yield* shelfOf(of).set(shelfKey, [...shelf.filter((other) => other !== entry), next]);
      });

    const keyOf = ({ environment, account, workspace, generation }: ShelfOf) =>
      placeKey({ owner: { environment, account }, workspace, generation });
    /** Whether the skill is still in the list shown, in the same life of the workspace's data. */
    const isListed = ({ skill, ...of }: SkillOf) =>
      Effect.map(
        Stream.runHead(list.view),
        Option.exists(
          (view) =>
            view.status === 'ready' &&
            placeKey(view) === keyOf(of) &&
            Option.exists(view.copy, ({ skills }) => skills.some(({ id }) => id === skill)),
        ),
      );

    /** The other workspaces of the account, which share the limit. */
    const besides = ({ environment, account, workspace }: SkillOf) =>
      Effect.gen(function* () {
        const snapshot = Option.flatMap(yield* Stream.runHead(choice.view), (view) =>
          view.status === 'ready' ? view.snapshot : Option.none(),
        );
        const ids = Option.match(snapshot, {
          onNone: () => [],
          onSome: ({ copy }) => copy.workspaces.map(({ id }) => id),
        }).filter((id) => id !== workspace);
        const places: Array<ShelfOf> = [];
        for (const id of ids) {
          const generation = yield* environments.generation({
            environment,
            account,
            workspace: id,
          });
          if (Option.isSome(generation))
            places.push({ environment, account, workspace: id, generation: generation.value });
        }
        return places;
      });

    /** Records which operation failed and how, never what the text says. */
    const logFailure = (operation: string, failure: StorageFailure) =>
      Effect.logError('skill text not read or stored', Cause.fail(failure)).pipe(
        Effect.annotateLogs('operation', `skill-text.${operation}`),
      );
    /** Runs a change whole and after the one before it. */
    const change = (operation: string, effect: Effect.Effect<void, StorageFailure>) =>
      effect.pipe(
        Effect.catch((failure) => logFailure(operation, failure)),
        Effect.uninterruptible,
        lock.withPermits(1),
      );

    const dropText = (of: SkillOf) =>
      Effect.andThen(
        removeText(of),
        changeEntry(of, (entry) => ({ ...entry, bytes: 0 })),
      );

    const store = (of: SkillOf, text: SkillText) =>
      Effect.gen(function* () {
        const fitting = storable(text);
        // The earlier text is no longer the skill's, and must not be read as if it were.
        if (Option.isNone(fitting)) return yield* dropText(of);
        const { form, bytes } = fitting.value;
        const entries = yield* Effect.forEach([of, ...(yield* besides(of))], (place) =>
          Effect.map(readShelf(place), (shelf) =>
            shelf.map((entry) => ({ ...entry, of: { ...place, skill: entry.skill } })),
          ),
        );
        const isOwn = ({ of: { workspace, skill } }: { readonly of: SkillOf }) =>
          workspace === of.workspace && skill === of.skill;
        const kept = entries.flat();
        const openedAt = kept.find(isOwn)?.openedAt ?? 0;
        const going = roomFor(
          { bytes, openedAt },
          kept.filter((entry) => !isOwn(entry)),
        );
        if (going === undefined) return yield* dropText(of);
        for (const entry of going) yield* dropText(entry.of);
        // The size first: a text the shelf does not count could never be dropped to make room.
        yield* changeEntry(of, (entry) => ({ ...entry, bytes: Math.max(bytes, entry.bytes) }));
        yield* textOf(of).set(textKey, form);
        yield* textOf(of).removeSetAside(textKey);
        yield* changeEntry(of, (entry) => ({ ...entry, bytes }));
      });

    /** Removes the texts of the skills that are not among `listed`. */
    const prune = (place: ShelfOf, listed: ReadonlySet<SkillId>) =>
      Effect.gen(function* () {
        const shelf = yield* readShelf(place);
        const left = shelf.filter(({ skill }) => listed.has(skill));
        if (left.length === shelf.length) return;
        for (const { skill } of shelf)
          if (!listed.has(skill)) yield* removeText({ ...place, skill });
        yield* shelfOf(place).set(shelfKey, left);
      });

    // A skill that left the list takes its text with it. A list with an entry the app could not read may still have it.
    yield* Effect.forkScoped(
      list.view.pipe(
        Stream.changesWith(
          (a, b) => a.status === 'ready' && b.status === 'ready' && a.copy === b.copy,
        ),
        Stream.runForEach((view) => {
          if (view.status !== 'ready' || Option.isNone(view.copy) || view.copy.value.unreadable > 0)
            return Effect.void;
          const { owner, workspace, generation } = view;
          const { environment, account } = owner;
          return change(
            'prune',
            prune(
              { environment, account, workspace, generation },
              new Set(view.copy.value.skills.map(({ id }) => id)),
            ),
          );
        }),
      ),
    );

    const whileListed = (of: SkillOf, effect: Effect.Effect<void, StorageFailure>) =>
      Effect.flatMap(isListed(of), (listed) => (listed ? effect : Effect.void));

    return SkillTexts.of({
      saved: (of) =>
        Effect.gen(function* () {
          const text = yield* textOf(of).get(textKey);
          if (Option.isNone(text)) return Option.none();
          const entry = (yield* readShelf(of)).find(({ skill }) => skill === of.skill);
          return Option.some({ text: text.value, version: Option.fromUndefinedOr(entry?.version) });
        }).pipe(
          Effect.catch((failure) => Effect.as(logFailure('read', failure), Option.none())),
          lock.withPermits(1),
        ),
      shown: (of) =>
        change(
          'open',
          whileListed(
            of,
            Effect.flatMap(Clock.currentTimeMillis, (openedAt) =>
              changeEntry(of, (entry) => ({ ...entry, openedAt })),
            ),
          ),
        ),
      save: (of, text) => change('store', whileListed(of, store(of, text))),
      saveVersion: (of, version) =>
        change(
          'version',
          whileListed(
            of,
            changeEntry(of, ({ version: _, ...entry }) => ({
              ...entry,
              ...(Option.isSome(version) ? { version: version.value } : {}),
            })),
          ),
        ),
      remove: (of) =>
        change(
          'remove',
          Effect.gen(function* () {
            yield* removeText(of);
            const shelf = yield* readShelf(of);
            yield* shelfOf(of).set(
              shelfKey,
              shelf.filter(({ skill }) => skill !== of.skill),
            );
          }),
        ),
    });
  }),
);
