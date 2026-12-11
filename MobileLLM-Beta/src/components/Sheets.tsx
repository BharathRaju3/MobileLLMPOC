/**
 * Pop-ups: a list to pick from, a menu of actions, and a text to edit.
 * Render them only while open.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button, Hint, LinkRow, SearchBox, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: theme.background }]}>
          <ThemedText type="smallBold" numberOfLines={2} style={[styles.title, { color: theme.textSecondary }]}>
            {title}
          </ThemedText>
          {children}
        </View>
      </View>
    </Modal>
  );
}

export interface Option {
  id: string;
  title: string;
  subtitle?: string;
  left?: ReactNode;
}

/** Lists longer than this can be searched. */
const SEARCH_FROM = 7;

const contains = (o: Option, query: string) => `${o.title}\n${o.subtitle ?? ''}`.toLowerCase().includes(query.trim().toLowerCase());

export function PickerSheet({
  title,
  options,
  selectedId,
  onSelect,
  onClose,
  empty,
  footer,
}: {
  title: string;
  options: Option[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  /** Shown when there is nothing to pick. */
  empty?: string;
  footer?: { icon: IconName; title: string; onPress: () => void };
}) {
  const theme = useTheme();
  const [search, setSearch] = useState('');
  return (
    <Sheet title={title} onClose={onClose}>
      {options.length > SEARCH_FROM && (
        <View style={styles.padded}>
          <SearchBox value={search} onChange={setSearch} label="Search this list" />
        </View>
      )}
      <ScrollView keyboardShouldPersistTaps="handled">
        {options.length === 0 && empty && (
          <View style={styles.padded}>
            <Hint text={empty} />
          </View>
        )}
        {options.filter((o) => contains(o, search)).map((o) => (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityState={{ selected: o.id === selectedId }}
            accessibilityLabel={o.title}
            onPress={() => {
              onClose();
              onSelect(o.id);
            }}
            style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
            {o.left}
            <View style={{ flex: 1 }}>
              <ThemedText numberOfLines={1}>{o.title}</ThemedText>
              {!!o.subtitle && (
                <ThemedText type="small" numberOfLines={1} style={{ color: theme.textSecondary }}>
                  {o.subtitle}
                </ThemedText>
              )}
            </View>
            {o.id === selectedId && <Ionicons name="checkmark" size={20} color={theme.accent} />}
          </Pressable>
        ))}
        {footer && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              footer.onPress();
            }}
            style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.backgroundSelected }]}>
            <Ionicons name={footer.icon} size={28} color={theme.accent} />
            <ThemedText style={{ color: theme.accent }}>{footer.title}</ThemedText>
          </Pressable>
        )}
      </ScrollView>
    </Sheet>
  );
}

export interface MenuItem {
  icon: IconName;
  title: string;
  onPress: () => void;
  danger?: boolean;
  /** The menu's owner replaces it with something else. */
  keepOpen?: boolean;
}

export function MenuSheet({
  title,
  note,
  items,
  onClose,
}: {
  title: string;
  note?: string | null;
  items: MenuItem[];
  onClose: () => void;
}) {
  return (
    <Sheet title={title} onClose={onClose}>
      {note && (
        <View style={styles.padded}>
          <Hint text={note} />
        </View>
      )}
      <ScrollView>
        {items.map((item) => (
          <View key={item.title} style={styles.padded}>
            <LinkRow
              icon={item.icon}
              title={item.title}
              danger={item.danger}
              onPress={() => {
                if (!item.keepOpen) onClose();
                item.onPress();
              }}
            />
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}

/** The model's idea for a text. Closing the sheet stops it. */
function useSuggestion(suggest: ((signal: AbortSignal) => Promise<string | null>) | undefined, now: boolean, onText: (text: string) => void) {
  const [thinking, setThinking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const ask = () => {
    if (!suggest || running.current) return;
    const abort = (running.current = new AbortController());
    setThinking(true);
    setProblem(null);
    suggest(abort.signal)
      .then((text) => {
        if (text && !abort.signal.aborted) onText(text);
      })
      .catch((e) => !abort.signal.aborted && setProblem(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        if (running.current !== abort) return;
        running.current = null;
        setThinking(false);
      });
  };
  const stop = () => {
    running.current?.abort();
    running.current = null;
    setThinking(false);
  };
  useEffect(() => {
    if (now) ask();
    return () => running.current?.abort();
    // Once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { thinking, problem, ask, stop };
}

/** Edit a text. The buttons are above it, where the keyboard can't cover them. */
export function TextSheet({
  title,
  initial,
  multiline = false,
  allowEmpty = false,
  maxLength,
  suggest,
  suggestNow = false,
  onSave,
  onClose,
}: {
  title: string;
  initial: string;
  multiline?: boolean;
  allowEmpty?: boolean;
  maxLength?: number;
  /** Offer the model's idea for this text. Resolves to null when stopped. */
  suggest?: (signal: AbortSignal) => Promise<string | null>;
  /** Ask for it right away. */
  suggestNow?: boolean;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [text, setText] = useState(initial);
  const canSave = allowEmpty || !!text.trim();
  const { thinking, problem, ask, stop } = useSuggestion(suggest, suggestNow, setText);
  const save = () => {
    const changed = text.trim() !== initial.trim();
    if (changed && !canSave) return Alert.alert("It can't be empty", 'Write something, or tap Cancel to leave it as it was.');
    onClose();
    if (changed) onSave(text.trim());
  };
  return (
    // Not closed by a tap outside: that would lose what was typed.
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, styles.top, { paddingTop: insets.top + Spacing.three }]}>
        <View style={[styles.sheet, styles.editor, { backgroundColor: theme.background }]}>
          <ThemedText type="smallBold">{title}</ThemedText>
          <View style={styles.buttons}>
            <Button title="Cancel" kind="secondary" onPress={onClose} style={{ flex: 1 }} />
            <Button title="Save" onPress={save} style={{ flex: 1 }} />
          </View>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline={multiline}
            maxLength={maxLength}
            autoFocus
            onSubmitEditing={multiline ? undefined : save}
            cursorColor={theme.accent}
            selectionColor={theme.accent}
            accessibilityLabel={title}
            style={[
              styles.input,
              { color: theme.text, backgroundColor: theme.backgroundElement },
              multiline && { minHeight: 120, maxHeight: height * 0.32, textAlignVertical: 'top' },
            ]}
          />
          {suggest && (
            <Button
              title={thinking ? 'Thinking… Tap to stop' : 'Suggest a name'}
              kind="secondary"
              icon={thinking ? 'stop' : 'sparkles-outline'}
              onPress={thinking ? stop : ask}
            />
          )}
          {problem && <Hint text={problem} color="danger" />}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: Spacing.four },
  top: { justifyContent: 'flex-start' },
  sheet: { borderRadius: Spacing.three, paddingVertical: Spacing.two, maxHeight: '75%' },
  title: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  padded: { paddingHorizontal: Spacing.three },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    gap: Spacing.three,
  },
  editor: { padding: Spacing.three, gap: Spacing.three },
  buttons: { flexDirection: 'row', gap: Spacing.two },
  input: { fontSize: 16, borderRadius: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: 12, minHeight: 48 },
});
