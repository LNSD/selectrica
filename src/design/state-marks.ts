import type { Member } from './palette';

// Which drawing and which colour stand for each state of an issue and of a pull request, apart from the drawing so the
// pairs can be checked without a screen.

/** The seven shapes an issue status is drawn in. A workspace's own statuses use the same seven. */
export type IssueStatusShape =
  'dotted' | 'circle' | 'half' | 'three_quarters' | 'check' | 'slash' | 'cross';

/** The built-in issue statuses, by the server's word for each. */
export const issueStatusMarks = {
  backlog: { shape: 'dotted', color: 'offline' },
  todo: { shape: 'circle', color: 'offline' },
  in_progress: { shape: 'half', color: 'warning' },
  in_review: { shape: 'three_quarters', color: 'idle' },
  done: { shape: 'check', color: 'working' },
  blocked: { shape: 'slash', color: 'failed' },
  cancelled: { shape: 'cross', color: 'offline' },
} as const satisfies {
  readonly [status: string]: { readonly shape: IssueStatusShape; readonly color: Member };
};

/** The states of a pull request, each with the name of its Lucide icon. */
export const pullRequestMarks = {
  draft: { icon: 'git-pull-request-draft', color: 'offline' },
  open: { icon: 'git-pull-request', color: 'idle' },
  merged: { icon: 'git-merge', color: 'merged' },
  closed: { icon: 'git-pull-request-closed', color: 'failed' },
} as const satisfies {
  readonly [state: string]: { readonly icon: string; readonly color: Member };
};

export type PullRequestState = keyof typeof pullRequestMarks;

/** How wide a state mark is, in points, when its caller does not say. */
export const markSize = 14;

/** How heavy a mark's lines are on Lucide's grid of 24: 1.5 points at the default size, growing with the mark. */
export const markStroke = (1.5 * 24) / markSize;
