import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { motionStandsStill } from '../../design/busy';
import { TextAction } from '../../design/link';
import { space } from '../../design/space';
import { StepRow, StepsNote, StepText, WorkLine, WorkTime } from '../../design/work-steps';
import type { Step } from '../../services/chat-steps';
import { useCopy } from '../diagnostics/copy';
import {
  runningTime,
  spentTime,
  stepDetail,
  stepsName,
  stoppedLabel,
  workedLabel,
  workingText,
} from './messages';
import type { ChatPart } from './rows';
import { activityText, ranText, stepLine } from './step-text';

type Part<K extends ChatPart['kind']> = Extract<ChatPart, { kind: K }>;

/** Time that runs from `since`, counted by itself so that nothing beside it is drawn again. */
const RunningTime = ({ since }: { readonly since: number }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (motionStandsStill()) return;
    const ticking = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(ticking);
  }, []);
  return <WorkTime text={runningTime(now - since)} />;
};

/** What the agent does now, or that it is done and how long it took, over its steps. */
export const Work = ({
  part: { state, step, since, took, toggles },
  agentName,
  onToggle,
}: {
  readonly part: Part<'work'>;
  readonly agentName: string;
  readonly onToggle: (key: string, isOpen: boolean) => void;
}) => {
  const label =
    state === 'worked'
      ? workedLabel
      : state === 'stopped'
        ? stoppedLabel(took !== undefined)
        : step === undefined
          ? workingText(agentName)
          : activityText(step);
  const isOpen = toggles?.isOpen === true;
  return (
    <WorkLine
      state={state}
      label={label}
      name={stepsName(label, isOpen)}
      time={
        since !== undefined ? (
          <RunningTime since={since} />
        ) : took === undefined ? null : (
          <WorkTime text={spentTime(took)} />
        )
      }
      open={isOpen}
      onPress={toggles && (() => onToggle(toggles.key, !isOpen))}
    />
  );
};

/** One step, with what it ran and gave back once it is opened. */
export const WorkStep = ({
  part: { key, step, isCurrent, isOver, isOpen },
  onToggle,
}: {
  readonly part: Part<'step'>;
  readonly onToggle: (key: string, isOpen: boolean) => void;
}) => {
  const { verb, target, isCode } = stepLine(step, isCurrent);
  const ran = ranText(step);
  const opens = !step.isHidden && (step.kind === 'tool' || ran !== undefined);
  return (
    <StepRow
      verb={verb}
      target={target}
      isCode={isCode}
      look={
        step.isHidden ? 'private' : step.kind === 'error' ? 'error' : isCurrent ? 'current' : 'done'
      }
      onPress={opens ? () => onToggle(key, !isOpen) : undefined}
    >
      {isOpen && opens ? <Detail step={step} ran={ran} isOver={isOver} /> : null}
    </StepRow>
  );
};

const Detail = ({
  step,
  ran,
  isOver,
}: {
  readonly step: Step;
  readonly ran: string | undefined;
  readonly isOver: boolean;
}) => {
  const copy = useCopy();
  const output = step.kind === 'tool' ? step.output : undefined;
  return (
    <View style={{ gap: space[1] }}>
      {ran === undefined ? null : (
        <StepText
          title={step.kind === 'tool' ? stepDetail.ran : stepDetail.text}
          text={ran}
          copyLabel={stepDetail.copyRan}
          onCopy={() => void copy(ran, stepDetail.copied)}
        />
      )}
      {step.kind !== 'tool' ? null : output === undefined || output.text === '' ? (
        <StepsNote
          kind="plain"
          text={output === undefined && !isOver ? stepDetail.waiting : stepDetail.nothing}
        />
      ) : (
        <StepText
          title={stepDetail.output}
          text={output.text}
          cutNote={output.isCut ? stepDetail.cut : undefined}
          copyLabel={stepDetail.copyOutput}
          onCopy={() => void copy(output.text, stepDetail.copied)}
        />
      )}
    </View>
  );
};

/** Brings back the steps before those shown. */
export const EarlierSteps = ({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) => (
  <View style={{ paddingLeft: space[4] }}>
    <TextAction label={label} onPress={onPress} />
  </View>
);
