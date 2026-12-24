/** @module-tag unit */
import { describe, expect, test } from 'vitest';
import { enter } from './code-entry';

/** One change of a six-digit field that holds `code` and has reported nothing its caller has not taken. */
const change = (code: string, text: string, over: Partial<Parameters<typeof enter>[0]> = {}) =>
  enter({ code, reported: code, text, length: 6, selected: false, refused: false, ...over });

const code = (digits: string) => ({ kind: 'code', code: digits });
const ignored = { kind: 'ignored' };
const notACode = { kind: 'not-a-code' };

describe('a keypress in the code field', () => {
  test.each([
    ['a digit fills the next box', '418', '4183', code('4183')],
    ['a digit after a full code changes nothing', '418302', '4183027', ignored],
    ['a letter changes nothing', '418', '418a', ignored],
    ['a dash changes nothing', '418', '418-', ignored],
    ['Backspace takes the last digit off', '418302', '41830', code('41830')],
    ['Backspace takes the only digit off', '4', '', code('')],
    ['a digit over the whole number selected starts a new code', '418302', '9', code('9')],
    ['Backspace over the whole number selected clears it', '418302', '', code('')],
  ])('%s', (_, before, text, expected) => {
    expect(change(before, text)).toEqual(expected);
  });

  test('a digit after a refused code starts a new one', () => {
    expect(change('418302', '4183029', { refused: true })).toEqual(code('9'));
  });

  test('Backspace after a refused code takes one digit off', () => {
    expect(change('418302', '41830', { refused: true })).toEqual(code('41830'));
  });

  test('a quick second digit follows the one that started a new code', () => {
    // The input still shows the refused code with both digits after it.
    expect(change('9', '41830295', { reported: '4183029' })).toEqual(code('95'));
  });

  test('a quick second digit after a full code is ignored, not taken for a paste', () => {
    expect(change('418302', '41830278', { reported: '4183027' })).toEqual(ignored);
  });

  test('a slower second digit follows it too, once the input shows the new code', () => {
    expect(change('9', '95', { reported: '4183029' })).toEqual(code('95'));
  });
});

describe('a paste in the code field', () => {
  test.each([
    ['fills an empty field', '', '418302', code('418302')],
    ['drops a space', '', '418 302', code('418302')],
    ['drops a dash', '', '418-302', code('418302')],
    ['replaces a partial code', '55', '55418302', code('418302')],
    ['replaces a full code', '555555', '555555418302', code('418302')],
    [
      'takes the one six-digit number of a sentence',
      '',
      'Your code is 418302, valid until 14:30.',
      code('418302'),
    ],
    ['refuses two six-digit numbers', '', '418302 or 555666', notACode],
    ['refuses a longer number', '', '4183021', notACode],
    ['refuses text with no number', '41', '41hello', notACode],
    [
      'refuses a code that replaced its own first digits unselected, which looks like the rest of it added',
      '418',
      '418302',
      notACode,
    ],
  ])('%s', (_, before, text, expected) => {
    expect(change(before, text)).toEqual(expected);
  });

  test('over the whole number selected may begin with the digits it replaces', () => {
    expect(change('418', '418 302', { selected: true })).toEqual(code('418302'));
  });

  test('may begin with a digit the full field just ignored', () => {
    expect(change('418302', '418302712345', { reported: '4183027' })).toEqual(code('712345'));
  });
});
