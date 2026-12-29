/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { issueStatusMarks, pullRequestMarks } from './state-marks';

describe('the mark of a state', () => {
  test('gives each built-in issue status its shape and colour', () => {
    expect(issueStatusMarks).toEqual({
      backlog: { shape: 'dotted', color: 'offline' },
      todo: { shape: 'circle', color: 'offline' },
      in_progress: { shape: 'half', color: 'warning' },
      in_review: { shape: 'three_quarters', color: 'idle' },
      done: { shape: 'check', color: 'working' },
      blocked: { shape: 'slash', color: 'failed' },
      cancelled: { shape: 'cross', color: 'offline' },
    });
  });

  test('gives each pull request state its icon and colour', () => {
    expect(pullRequestMarks).toEqual({
      draft: { icon: 'git-pull-request-draft', color: 'offline' },
      open: { icon: 'git-pull-request', color: 'idle' },
      merged: { icon: 'git-merge', color: 'merged' },
      closed: { icon: 'git-pull-request-closed', color: 'failed' },
    });
  });
});
