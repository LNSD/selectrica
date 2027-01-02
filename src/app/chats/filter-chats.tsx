import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { AgentId } from '../../client/agents';
import { Button } from '../../design/button';
import { ChoiceChip, ChoiceChips } from '../../design/choice-chips';
import { ChoicePill } from '../../design/choice-pill';
import { useNarrow } from '../../design/narrow';
import { shrinksFirst } from '../../design/sheet';
import { minimumTarget, space } from '../../design/space';
import { byName } from '../../services/by-name';
import type { ChatCopy } from '../../services/chats';
import type { ReadyList } from '../../services/workspace-list';
import { useAgentPicture } from '../agents/avatar';
import { useClose } from '../close';
import { NothingYet } from '../launch-screen';
import { Replace } from '../replace';
import { SignedIn } from '../signed-in';
import { useChosen } from '../workspace/page';
import { LowOver } from './chat-sheet';
import { useChatFilter, useSetChatFilter } from './filter-state';
import {
  allChatsLabel,
  anyAgentLabel,
  clearFiltersLabel,
  filterAgentLabel,
  filterShowLabel,
  filterTitle,
  showFilteredLabel,
  unnamedAgent,
  unreadLabel,
} from './messages';
import { type ChatFilter, isOn, noFilter, passes } from './narrowing';
import { useAgentOf, useChatsOf } from './view';

/** What the list of conversations is narrowed to, chosen over it. It changes as the person says so, and not by Back. */
export default function FilterChats() {
  return <SignedIn>{() => <OverList />}</SignedIn>;
}

const OverList = () => {
  const { view, chosen } = useChosen();
  const { ready, copy } = useChatsOf(chosen?.id);
  if (view === undefined) return <NothingYet />;
  // The places say why there is none.
  if (chosen === undefined) return <Replace to="Places" />;
  if (ready === undefined || copy === undefined) return <NothingYet />;
  return <Choices place={ready} copy={copy} />;
};

const Choices = ({
  place,
  copy,
}: {
  readonly place: ReadyList<ChatCopy>;
  readonly copy: ChatCopy;
}) => {
  const close = useClose();
  const isNarrow = useNarrow();
  const applied = useChatFilter(place);
  const { filterBy } = useSetChatFilter();
  const [filter, setFilter] = useState(applied);
  const pictureOf = useAgentPicture();
  const agents = useAgentsIn(place, copy, filter.agent);
  const left = copy.chats.filter(passes(filter));
  const active = left.filter(({ isArchived }) => !isArchived).length;
  const apply = (next: ChatFilter) => {
    filterBy(place, next);
    close();
  };
  return (
    <LowOver title={filterTitle} onClose={close}>
      <ScrollView style={[shrinksFirst, styles.choices]} contentContainerStyle={styles.groups}>
        <ChoiceChips label={filterShowLabel}>
          <ChoiceChip
            label={allChatsLabel}
            chosen={!filter.onlyUnread}
            onChoose={() => setFilter({ ...filter, onlyUnread: false })}
          />
          <ChoiceChip
            label={unreadLabel}
            chosen={filter.onlyUnread}
            onChoose={() => setFilter({ ...filter, onlyUnread: true })}
          />
        </ChoiceChips>
        <ChoiceChips label={filterAgentLabel} ofPills>
          <ChoicePill
            label={anyAgentLabel}
            chosen={filter.agent === undefined}
            onChoose={() => setFilter({ ...filter, agent: undefined })}
          />
          {agents.map(({ id, name, agent }) => (
            <ChoicePill
              key={id}
              label={name}
              agent={pictureOf(agent)}
              chosen={filter.agent === id}
              onChoose={() => setFilter({ ...filter, agent: id })}
            />
          ))}
        </ChoiceChips>
      </ScrollView>
      <View style={isNarrow ? styles.stacked : styles.beside}>
        <View style={isNarrow ? undefined : styles.half}>
          <Button
            kind="secondary"
            label={clearFiltersLabel}
            disabled={!isOn(applied) && !isOn(filter)}
            onPress={() => apply(noFilter)}
          />
        </View>
        <View style={isNarrow ? undefined : styles.half}>
          <Button
            kind="primary"
            label={showFilteredLabel(active, left.length - active)}
            onPress={() => apply(filter)}
          />
        </View>
      </View>
    </LowOver>
  );
};

/**
 * The agents the list can be narrowed to, by name: those the person has a conversation with, as any other would leave
 * nothing, and the one `chosen` whatever became of its conversations.
 */
const useAgentsIn = (
  { workspace }: ReadyList<ChatCopy>,
  { chats }: ChatCopy,
  chosen: AgentId | undefined,
) => {
  const agentOf = useAgentOf(workspace);
  const ids = new Set(chats.flatMap(({ agent }) => agent ?? []));
  if (chosen !== undefined) ids.add(chosen);
  return [...ids]
    .flatMap((id) => {
      const agent = agentOf(id);
      // Without a name, nobody could tell which one it is.
      return agent === undefined && id !== chosen
        ? []
        : [{ id, name: agent?.name ?? unnamedAgent, agent }];
    })
    .sort(
      byName(
        ({ name }) => name,
        ({ id }) => id,
      ),
    );
};

const styles = StyleSheet.create({
  // At the largest text its name and buttons take what room there is, and a line of chips still shows.
  choices: { flexGrow: 0, minHeight: 2 * minimumTarget },
  groups: { gap: space[4] },
  beside: { flexDirection: 'row', gap: space[2] },
  stacked: { flexDirection: 'column-reverse', gap: space[2] },
  half: { flex: 1 },
});
