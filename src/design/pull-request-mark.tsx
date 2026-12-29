import type { LucideIcon } from 'lucide-react-native';
import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from './icons';
import { markSize, type PullRequestState, pullRequestMarks } from './state-marks';
import { useTheme } from './theme';

const glyphs: {
  readonly [I in (typeof pullRequestMarks)[PullRequestState]['icon']]: LucideIcon;
} = {
  'git-pull-request-draft': GitPullRequestDraft,
  'git-pull-request': GitPullRequest,
  'git-merge': GitMerge,
  'git-pull-request-closed': GitPullRequestClosed,
};

/** 1.5 points at the default size, the weight of the issue mark's ring, on Lucide's grid of 24. It grows with the size. */
const stroke = (1.5 * 24) / markSize;

/** A pull request's state as one symbol, each with an icon of its own. `size` is in points. */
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
  return <Glyph size={size} color={colors[color]} strokeWidth={stroke} />;
};
