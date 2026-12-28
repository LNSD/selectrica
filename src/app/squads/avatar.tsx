import { useAtomValue } from '@effect/atom-react';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import type { ComponentProps } from 'react';
import { SquadAvatar as Drawn } from '../../design/avatar';
import type { KeptSquad } from '../../services/squads';
import { squadPictures } from './view';

/** A squad's avatar: the picture the phone holds for it, its emoji, or the squads' mark. */
export const SquadAvatar = ({
  squad,
  size,
}: {
  readonly squad: KeptSquad;
  readonly size: ComponentProps<typeof Drawn>['size'];
}) => {
  const pictures = useAtomValue(squadPictures);
  return (
    <Drawn
      size={size}
      emoji={squad.emoji}
      image={AsyncResult.isSuccess(pictures) ? pictures.value.get(squad.id) : undefined}
    />
  );
};
