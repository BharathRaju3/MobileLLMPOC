/**
 * "Chat with …" button: picks the character (or, with kind="user", the
 * persona) for a chat. The list ends with a link to create a new one.
 */
import { router } from 'expo-router';

import Avatar from '@/components/Avatar';
import PickerButton from '@/components/PickerButton';
import { characterOf, useLibrary } from '@/state/library';
import type { CharacterKind } from '@/types/ChatTypes';

export default function CharacterPicker({
  kind = 'assistant',
  selectedId,
  onSelect,
}: {
  kind?: CharacterKind;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const all = useLibrary((s) => s.characters);
  const selected = characterOf(all, selectedId, kind);
  const noun = kind === 'user' ? 'persona' : 'character';
  return (
    <PickerButton
      left={selected && <Avatar name={selected.name} uri={selected.avatarUri} size={22} />}
      label={selected?.name ?? `Choose a ${noun}`}
      accessibilityLabel={`${kind === 'user' ? 'Persona' : 'Chat with'}: ${selected?.name ?? 'none'}. Change ${noun}`}
      title={kind === 'user' ? 'Chat as' : 'Chat with'}
      options={all
        .filter((c) => c.kind === kind)
        .map((c) => ({
          id: c.id,
          title: c.name,
          subtitle: c.definition,
          left: <Avatar name={c.name} uri={c.avatarUri} size={36} />,
        }))}
      selectedId={selected?.id ?? null}
      onSelect={onSelect}
      footer={{
        icon: 'add-circle-outline',
        title: `New ${noun}`,
        onPress: () => router.push({ pathname: '/character/[id]', params: { id: 'new', kind } }),
      }}
    />
  );
}
