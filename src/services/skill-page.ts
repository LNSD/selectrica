import {
  Clock,
  type DateTime,
  Effect,
  FiberHandle,
  Option,
  Queue,
  Schema,
  Stream,
  SubscriptionRef,
} from 'effect';
import type { Failure } from '../client/failure';
import { readSkill, readSkillVersions, type SkillDetail } from '../client/skills';
import { isUnreadable } from '../client/tolerant';
import { type LiveEvent, LiveEvents } from './live-events';
import { keepLoaded, type PageLoad, pageOpens } from './page-load';
import { type SkillOf, type SkillText, SkillTexts } from './skill-texts';
import { SkillList } from './skills';
import { placeKey } from './workspace-list';

/** What the page of one skill, and that of each of its files, shows beside what the list says of it. */
export interface OpenedSkill {
  readonly text: Option.Option<SkillText>;
  readonly version: Option.Option<number>;
  /** The server no longer has the skill, or no longer lets this person see it. */
  readonly isGone: boolean;
  readonly loading: boolean;
  readonly failure: Option.Option<Failure>;
  /** The time a refusal stated, after a tap that it held back. */
  readonly heldUntil: Option.Option<DateTime.Utc>;
  readonly tryAgain: () => void;
  /** The page came back on screen, so its text is the last to make room for another. */
  readonly cameBack: () => void;
}

interface Held extends PageLoad {
  readonly text: Option.Option<SkillText>;
  readonly version: Option.Option<number>;
  /** Whether the server answered since the page opened: what the phone holds may be older. */
  readonly wasRead: boolean;
}

/** Which skill an event is about. @server present by Multica v0.15.0, unconfirmed (upstream `server/internal/handler/skill.go` at `2e230d5e`) */
const SkillEvent = Schema.Struct({ payload: Schema.Struct({ skill_id: Schema.String }) });
const decodeSkillEvent = Schema.decodeUnknownOption(SkillEvent, { errors: 'all' });

/** Whether an event says that this skill changed; one that does not say whose may be this one's. */
const isAbout =
  ({ skill }: SkillOf) =>
  ({ frame }: LiveEvent) =>
    Option.match(decodeSkillEvent(frame), {
      onNone: () => true,
      onSome: ({ payload }) => payload.skill_id === skill,
    });

const toText = ({ content, files }: SkillDetail, loadedAt: number): SkillText => ({
  content,
  files: (files ?? []).flatMap((file) => (isUnreadable(file) ? [] : [file])),
  unreadable: (files ?? []).filter(isUnreadable).length,
  loadedAt,
});

const sameText = (a: SkillText, b: SkillText) =>
  a.content === b.content &&
  a.unreadable === b.unreadable &&
  a.files.length === b.files.length &&
  a.files.every(
    ({ path, content }, index) =>
      path === b.files[index]?.path && content === b.files[index]?.content,
  );

/**
 * Whether a failure says that this skill is not there for this person. A refusal can also be of a disabled account, which
 * the client cannot tell from one of the skill and whose data stays (adr-014 decision 12). So only a skill that is not
 * found loses its text here; one the person may not see any more loses it with its place in the list.
 */
const isGoneBy = (failure: Failure) =>
  failure.kind === 'not-found' || (failure.kind === 'not-allowed' && failure.reason === 'role');

/**
 * The content, files and version of one skill, for as long as its scope is open, which is while a page shows it. The
 * saved copy comes first, before anything is sent. The version has a request of its own once the text is there, which
 * holds nothing back and whose failure is told nowhere.
 */
export const openSkill = (of: SkillOf) =>
  Effect.gen(function* () {
    const list = yield* SkillList;
    const texts = yield* SkillTexts;
    const live = yield* LiveEvents;
    const { environment, account, workspace, generation, skill } = of;

    const saved = yield* texts.saved(of);
    yield* texts.shown(of);
    const held = yield* SubscriptionRef.make<Held>({
      ...pageOpens,
      wasRead: false,
      text: Option.map(saved, ({ text }) => text),
      version: Option.flatMap(saved, ({ version }) => version),
    });
    const update = (change: Partial<Held>) =>
      SubscriptionRef.update(held, (now) => ({ ...now, ...change }));

    // What follows a text that is shown already: a later one, or that the skill is gone, takes its place.
    const following = yield* FiberHandle.make<void, never>();
    const loadVersion = readSkillVersions(workspace, skill).pipe(
      Effect.map(([newest]) =>
        newest === undefined || isUnreadable(newest) ? Option.none() : Option.some(newest.version),
      ),
      Effect.flatMap((version) =>
        Effect.andThen(update({ version }), texts.saveVersion(of, version)),
      ),
      Effect.ignore,
    );

    const read = Effect.gen(function* () {
      const detail = yield* readSkill(workspace, skill).pipe(
        Effect.tapError(({ failure }) =>
          failure.kind === 'not-found'
            ? FiberHandle.clear(following).pipe(
                Effect.andThen(update({ text: Option.none(), version: Option.none() })),
                Effect.andThen(texts.remove(of)),
              )
            : Effect.void,
        ),
      );
      const text = toText(detail, yield* Clock.currentTimeMillis);
      const before = (yield* SubscriptionRef.get(held)).text;
      // The version of the text before this one is not this one's.
      const isNew = !Option.exists(before, (earlier) => sameText(earlier, text));
      yield* FiberHandle.run(
        following,
        Effect.gen(function* () {
          if (isNew) yield* texts.saveVersion(of, Option.none());
          yield* texts.save(of, text);
          yield* loadVersion;
        }),
      );
      return {
        wasRead: true,
        text: Option.some(text),
        ...(isNew ? { version: Option.none() } : {}),
      };
    });

    const tryNow = yield* keepLoaded({
      place: placeKey({
        owner: { environment, account },
        workspace,
        generation,
      }),
      list: list.view,
      held,
      isMissing: ({ wasRead }) => !wasRead,
      events: Stream.filter(live.events('skill'), isAbout(of)),
      read,
    });

    const taps = yield* Queue.unbounded<'try again' | 'came back'>();
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.flatMap(Queue.take(taps), (tap) => (tap === 'try again' ? tryNow : texts.shown(of))),
      ),
    );
    const tapped = (tap: 'try again' | 'came back') => () => {
      Queue.offerUnsafe(taps, tap);
    };
    const [tryAgain, cameBack] = [tapped('try again'), tapped('came back')];

    return Stream.map(
      SubscriptionRef.changes(held),
      ({ text, version, loading, failure, heldUntil }): OpenedSkill => ({
        text,
        version,
        isGone: Option.exists(failure, isGoneBy),
        loading,
        failure,
        heldUntil,
        tryAgain,
        cameBack,
      }),
    );
  });
