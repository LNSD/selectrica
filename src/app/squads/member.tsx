import { useNavigation } from '@react-navigation/native';
import { AgentAvatar as AgentCircle } from '../../design/avatar';
import { PersonAvatar } from '../../design/person';
import { MemberRow } from '../../design/squad';
import { agentStatus, StatusLabel } from '../../design/status';
import { AgentAvatar } from '../agents/avatar';
import { lineOf } from '../agents/row';
import { statusOf } from '../agents/standing';
import { tellsNoState } from '../agents/word';
import { useClock } from '../clock';
import { agentNotShown, memberRowName, personNotShownText, personText, roleText } from './messages';
import type { MemberNow } from './now';
import type { SquadsShown } from './view';

/** A member: an agent in the words of the Agents list, which opens its page, or a person or an agent not shown. */
export const Member = ({
  member,
  shown,
  last,
}: {
  readonly member: MemberNow;
  readonly shown: SquadsShown;
  readonly last: boolean;
}) => {
  const navigation = useNavigation();
  const now = useClock();
  if (member.kind === 'person') {
    const name = shown.personOf(member.id);
    const role = personText(member.role);
    const title = name ?? personNotShownText;
    return (
      <MemberRow
        name={memberRowName(title, undefined, [role], undefined)}
        title={title}
        unknown={name === undefined}
        lead={<PersonAvatar name={name ?? '?'} />}
        role={{ text: role, leads: false }}
        last={last}
      />
    );
  }
  const { leads } = member;
  const text = roleText(member.role, leads);
  const role = text === undefined ? undefined : { text, leads };
  if (member.shown === undefined) {
    const note = shown.agentsLoaded ? agentNotShown.body : agentNotShown.notLoaded;
    return (
      <MemberRow
        name={memberRowName(agentNotShown.title, undefined, [text, note], undefined)}
        title={agentNotShown.title}
        unknown
        lead={<AgentCircle size="row" />}
        role={role}
        note={note}
        last={last}
      />
    );
  }
  const { agent } = member.shown;
  const word = tellsNoState(agent) ? undefined : statusOf(member.shown);
  const line = lineOf(member.shown, now);
  return (
    <MemberRow
      name={memberRowName(agent.name, word && agentStatus[word].word, [text], line)}
      title={agent.name}
      lead={<AgentAvatar agent={agent} size="row" />}
      status={word === undefined ? undefined : <StatusLabel status={word} />}
      role={role}
      line={line}
      last={last}
      onPress={() => navigation.navigate('Agent', { agent: agent.id })}
    />
  );
};
