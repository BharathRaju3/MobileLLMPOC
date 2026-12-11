/** What the app's lists share: search, sort and filter, picking several items, and the way back to the top. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { explain } from '@/components/ChatMenu';
import { PickerSheet } from '@/components/Sheets';
import { ThemedText } from '@/components/themed-text';
import { Hint, IconButton, SearchBox, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Selection } from '@/hooks/use-selection';
import { useTheme } from '@/hooks/use-theme';
import { useLibrary } from '@/state/library';
import { SORT_LABELS, SORTS, type Filter, type ListName, type Sort } from '@/state/lists';

export function ListTools<T>({
  list,
  label,
  search,
  onSearch,
  filters = [],
  filter = null,
  onFilter,
}: {
  list: ListName;
  label: string;
  search: string;
  onSearch: (text: string) => void;
  filters?: Filter<T>[];
  filter?: Filter<T> | null;
  onFilter?: (id: string | null) => void;
}) {
  const theme = useTheme();
  const sort = useLibrary((s) => s.sorts[list]) ?? SORTS[list][0];
  const [open, setOpen] = useState<'sort' | 'filter' | null>(null);
  return (
    <View style={styles.tools}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <SearchBox value={search} onChange={onSearch} label={label} />
        </View>
        <IconButton icon="swap-vertical" label={`Sort: ${SORT_LABELS[sort]}`} size={22} onPress={() => setOpen('sort')} />
        {filters.length > 0 && (
          <IconButton icon={filter ? 'filter-circle' : 'filter'} label="Filter" size={22} color={filter ? 'accent' : undefined} onPress={() => setOpen('filter')} />
        )}
      </View>
      {filter && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove the filter ${filter.title}`}
          onPress={() => onFilter?.(null)}
          style={[styles.filter, { borderColor: theme.accent }]}>
          <ThemedText type="small" numberOfLines={1} style={{ flexShrink: 1 }}>
            {filter.group}: {filter.title}
          </ThemedText>
          <Ionicons name="close" size={16} color={theme.textSecondary} />
        </Pressable>
      )}
      {open === 'sort' && (
        <PickerSheet
          title="Sort by"
          options={SORTS[list].map((id) => ({ id, title: SORT_LABELS[id] }))}
          selectedId={sort}
          onSelect={(id) => void useLibrary.getState().setSort(list, id as Sort).catch(explain("Couldn't save that"))}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'filter' && (
        <PickerSheet
          title="Show only"
          options={[{ id: '', title: 'Everything' }, ...filters.map((f) => ({ id: f.id, title: f.title, subtitle: f.group }))]}
          selectedId={filter?.id ?? ''}
          onSelect={(id) => onFilter?.(id || null)}
          onClose={() => setOpen(null)}
        />
      )}
    </View>
  );
}

/** Takes the place of the screen's title, or sits under it, while items are being picked. */
export function SelectionBar({
  selection,
  onDelete,
  onExport,
  working = false,
  insetTop = false,
}: {
  selection: Pick<Selection, 'ids' | 'all' | 'clear'>;
  onDelete: () => void;
  onExport?: () => void;
  working?: boolean;
  /** At the top of a screen without a title bar of its own. */
  insetTop?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const none = selection.ids.length === 0 || working;
  return (
    <View style={[styles.bar, { backgroundColor: theme.backgroundElement }, insetTop && { paddingTop: insets.top + Spacing.one }]}>
      <IconButton icon="close" label="Stop selecting" size={24} onPress={selection.clear} />
      <ThemedText type="smallBold" style={{ flex: 1 }} accessibilityLiveRegion="polite">
        {working ? 'Preparing the files…' : `${selection.ids.length} selected`}
      </ThemedText>
      <IconButton icon="checkmark-done" label="Select all" size={24} disabled={working} onPress={selection.all} />
      {onExport && <IconButton icon="share-outline" label="Export the selected ones" size={24} disabled={none} onPress={onExport} />}
      <IconButton icon="trash-outline" label="Delete the selected ones" color="danger" size={24} disabled={none} onPress={onDelete} />
    </View>
  );
}

/** Asks once, with the number. */
export function confirmDeleteMany(count: number, one: string, many: string, note: string, onDelete: () => Promise<void>): void {
  Alert.alert(`Delete ${count} ${count === 1 ? one : many}?`, `${note} This can't be undone.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void onDelete().catch(explain("Couldn't delete everything")) },
  ]);
}

/** Whether an item is picked, at its left. */
export function Tick({ on }: { on: boolean }) {
  const theme = useTheme();
  return <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? theme.accent : theme.textSecondary} />;
}

export const NothingFound = ({ what }: { what: string }) => (
  <View style={styles.nothing}>
    <Hint text={`No ${what} like that. Try another word, or remove the filter.`} />
  </View>
);

export function RoundButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.round, { backgroundColor: theme.backgroundSelected, borderColor: theme.border }]}>
      <Ionicons name={icon} size={22} color={theme.text} />
    </Pressable>
  );
}

interface Scroller {
  scrollTo: (to: { y: number; animated: boolean }) => void;
}

/** Scrolled this far, a list offers the way back. */
const TO_TOP_AFTER_PX = 900;

/** A list in `children`, with a button back to its top once it has been scrolled. */
export function WithToTop({
  bottom = Spacing.four,
  children,
}: {
  bottom?: number;
  /** Give these to the list. */
  children: (list: { onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number; ref: (list: unknown) => void }) => ReactNode;
}) {
  const [away, setAway] = useState(false);
  const [list] = useState<{ current: unknown }>(() => ({ current: null }));
  const toTop = () => {
    // Every kind of list ends in a ScrollView.
    const current = list.current as (Partial<Scroller> & { getScrollResponder?: () => unknown }) | null;
    const scroller = (current?.getScrollResponder?.() ?? current) as Partial<Scroller> | null;
    scroller?.scrollTo?.({ y: 0, animated: true });
  };
  return (
    <View style={{ flex: 1 }}>
      {children({
        ref: (next) => {
          list.current = next;
        },
        onScroll: (e) => setAway(e.nativeEvent.contentOffset.y > TO_TOP_AFTER_PX),
        scrollEventThrottle: 100,
      })}
      {away && (
        <View style={[styles.floating, { bottom }]}>
          <RoundButton icon="arrow-up" label="Jump to the top" onPress={toTop} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center' },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: Spacing.two,
    minHeight: 36,
    maxWidth: '100%',
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: 18,
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one, minHeight: 56, paddingHorizontal: Spacing.two, paddingBottom: Spacing.one },
  nothing: { marginHorizontal: Spacing.three, marginVertical: Spacing.two },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  floating: { position: 'absolute', right: Spacing.three },
});
