import { ChoiceCard } from '../../design/choice-card';
import { runtimesTitle } from './messages';

/** Home's way to the runtimes. It reads nothing, so Home waits for nothing more. */
export const RuntimesButton = ({ onPress }: { readonly onPress: () => void }) => (
  <ChoiceCard symbol="runtimes" title={runtimesTitle} line={null} onPress={onPress} />
);
