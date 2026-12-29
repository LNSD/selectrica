/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { agentText, endOfCut, issueText, pullText, shortestTitle, titleIn } from './reference-text';

describe('the text a reference gives up', () => {
  test('is never an identifier or the number of a pull request', () => {
    expect(issueText('SEL-367')).toEqual({ kept: 'SEL-367' });
    expect(pullText(234)).toEqual({ kept: '#234' });
    expect(pullText(234, 'multica-ai/multica')).toEqual({
      cut: 'multica-ai/multica',
      kept: '#234',
    });
    expect(agentText('Sage')).toEqual({ cut: '@Sage' });
  });
});

describe('the shortest a title is cut to', () => {
  test.each([
    ['Runtimes', 'Runt…'],
    ['Read a workspace', 'Read…'],
    ['I am here', 'I am h…'],
    ['Runs', 'Runs'],
    ['Fix', 'Fix'],
  ])('is four letters of "%s"', (title, shortest) => {
    expect(shortestTitle(title)).toBe(shortest);
  });
});

describe('a title in the room it is given', () => {
  // As drawn at 7 a letter.
  const widths = { whole: 56, shortest: 35 };

  test.each([
    [80, 'whole'],
    [56, 'whole'],
    [55, 'cut'],
    [35, 'cut'],
    [34, 'left out'],
    [0, 'left out'],
  ])('of %i points is %s', (room, shown) => {
    expect(titleIn({ room, ...widths })).toBe(shown);
  });

  test('stays whole when it is narrower than four letters and an ellipsis', () => {
    expect(titleIn({ room: 30, whole: 30, shortest: 35 })).toBe('whole');
  });
});

describe('the end of a repository before its number', () => {
  test.each([
    ['whole', { room: 60, drawn: 60, ellipsis: 12 }, 0],
    ['whole, and rounded up to a pixel', { room: 60.6, drawn: 60, ellipsis: 12 }, 0],
    ['cut, with room left after its ellipsis', { room: 60, drawn: 40, ellipsis: 12 }, -8],
    ['cut, with an ellipsis wider than its room', { room: 60, drawn: 50, ellipsis: 12 }, 2],
    ['not measured yet', { room: 60, drawn: 0, ellipsis: 12 }, 0],
  ])('that is %s', (_, widths, end) => {
    expect(endOfCut(widths)).toBe(end);
  });
});
