/** @module-tag unit */
import { describe, expect, it } from '@effect/vitest';
import { Schema } from 'effect';
import { folderName, idOfFolder } from './image-files';

describe("an image folder's name", () => {
  it.prop(
    'is one safe path part from which the ID reads back',
    { id: Schema.NonEmptyString },
    ({ id }) => {
      const name = folderName(id);
      expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(idOfFolder(name)).toBe(id);
    },
    { tags: 'property' },
  );

  it.each(['..', '.', '../../other', 'a/b', '_2f_', 'é', '🦊', '\0'])(
    'holds no path for %j',
    (id) => {
      const name = folderName(id);
      expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(idOfFolder(name)).toBe(id);
    },
  );
});
