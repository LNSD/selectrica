import { StackActions, type StaticScreenProps, useNavigation } from '@react-navigation/native';
import { Option } from 'effect';
import { type ReactNode, useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../design/button';
import { CodeLines } from '../../design/code-lines';
import { MarkdownBlock } from '../../design/markdown';
import { type Block, blocksOf } from '../../design/markdown-blocks';
import { Message } from '../../design/message';
import { SkillFileHeading } from '../../design/skill-heading';
import { space } from '../../design/space';
import { Text } from '../../design/text';
import { SavedCopyLine } from '../agents/saved-copy';
import { ScreenList, ScreenScroll } from '../screen-scroll';
import { SignedIn } from '../signed-in';
import {
  backToSkillLabel,
  fileGoneText,
  fileTexts,
  inSkillText,
  noContentText,
  skillGoneText,
} from './messages';
import { type ListedSkill, OneSkill, SkillGone } from './one-skill';
import { shownText, TextState, useFileLinks, useOpenedSkill } from './opened';

/** One file of a skill, whole and to read only, from the same reading as the skill's own page. */
export default function SkillFile({
  route,
}: StaticScreenProps<{ readonly skill: string; readonly file: string }>) {
  const { skill, file } = route.params;
  return (
    <SignedIn>
      {({ notice, now }) => (
        <OneSkill skill={skill} notice={notice}>
          {(listed) => <File {...listed} path={file} notice={notice} now={now} />}
        </OneSkill>
      )}
    </SignedIn>
  );
}

const isMarkdown = (path: string) => /\.(?:md|markdown)$/i.test(path);

const File = ({
  skill,
  list,
  place,
  path,
  notice,
  now,
}: ListedSkill & {
  readonly path: string;
  readonly notice: ReactNode;
  readonly now: number;
}) => {
  const navigation = useNavigation();
  const { left, right, bottom } = useSafeAreaInsets();
  const opened = useOpenedSkill(place, skill.id);
  const text = opened === undefined ? undefined : Option.getOrUndefined(opened.text);
  const file = text?.files.find((its) => its.path === path);
  const content = typeof file?.content === 'string' ? file.content : undefined;
  const blocks = useMemo(
    () =>
      content === undefined || !isMarkdown(path) ? [] : blocksOf(content, { hasFrontMatter: true }),
    [content, path],
  );
  const openFile = useCallback(
    // Another page over this one, so Back returns to this file.
    (linked: string) =>
      navigation.dispatch(StackActions.push('SkillFile', { skill: skill.id, file: linked })),
    [navigation, skill.id],
  );
  const links = useFileLinks(text, path, openFile);
  const drawBlock = useCallback(
    (block: Block) => <MarkdownBlock block={block} links={links} />,
    [links],
  );
  if (opened?.isGone) return <SkillGone title={skillGoneText} notice={notice} />;

  const top = (
    <>
      {notice}
      <SkillFileHeading name={path} line={inSkillText(skill.name)} />
      <SavedCopyLine lists={shownText(opened, list)} now={now} />
      {text !== undefined && file === undefined ? (
        <View role="alert">
          <Message
            kind="notice"
            title={fileGoneText}
            actions={
              <Button
                kind="secondary"
                label={backToSkillLabel}
                onPress={() =>
                  navigation.dispatch(StackActions.popTo('Skill', { skill: skill.id }))
                }
              />
            }
          />
        </View>
      ) : (
        <TextState opened={opened} isShown={content !== undefined} texts={fileTexts} />
      )}
      {content?.trim() === '' ? <Text color="textSecondary">{noContentText}</Text> : null}
    </>
  );
  if (content === undefined || content.trim() === '') return <ScreenScroll>{top}</ScreenScroll>;
  if (isMarkdown(path)) return <ScreenList top={top} rows={blocks} drawRow={drawBlock} />;
  return (
    <View style={[styles.whole, { paddingLeft: left, paddingRight: right }]}>
      {/* It stays, so that scrolling sideways does not take it away. */}
      <View style={styles.top}>{top}</View>
      <CodeLines text={content} bottom={bottom} />
    </View>
  );
};

const styles = StyleSheet.create({
  whole: { flex: 1 },
  top: { padding: space[4], paddingBottom: 0, gap: space[4] },
});
