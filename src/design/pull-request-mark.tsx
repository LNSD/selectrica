import type { LucideIcon } from 'lucide-react-native';
import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from './icons';
import { markSize, markStroke, type PullRequestState, pullRequestMarks } from './state-marks';
import { useTheme } from './theme';

const glyphs: {
  readonly [I in (typeof pullRequestMarks)[PullRequestState]['icon']]: LucideIcon;
} = {
  'git-pull-request-draft': GitPullRequestDraft,
  'git-pull-request': GitPullRequest,
  'git-merge': GitMerge,
  'git-pull-request-closed': GitPullRequestClosed,
};

/** A pull request's state as one symbol, each with an icon of its own, as heavy as an issue's ring. `size` is in points. */
export const PullRequestMark = ({
  state,
  size = markSize,
}: {
  readonly state: PullRequestState;
  readonly size?: number;
}) => {
  const { colors } = useTheme();
  const { icon, color } = pullRequestMarks[state];
  const Glyph = glyphs[icon];
  return <Glyph size={size} color={colors[color]} strokeWidth={markStroke} />;
};
