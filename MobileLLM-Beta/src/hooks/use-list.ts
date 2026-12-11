import { useState } from 'react';

import { useLibrary } from '@/state/library';
import { containsWords, sortBy, SORTS, type Filter, type ListName, type Sortable } from '@/state/lists';

/** A list as the user wants to see it: searched, filtered and sorted. The sort order is remembered. */
export function useList<T>(
  list: ListName,
  items: T[],
  of: (item: T) => Sortable,
  /** What the search looks in. Leave it out when `items` were searched already. */
  words?: (item: T) => string,
  filters: Filter<T>[] = [],
) {
  const sort = useLibrary((s) => s.sorts[list]) ?? SORTS[list][0];
  const [search, setSearch] = useState('');
  const [filterId, setFilter] = useState<string | null>(null);
  const filter = filters.find((f) => f.id === filterId) ?? null;
  const query = search.trim();
  const found = items.filter((item) => (!filter || filter.test(item)) && (!query || !words || containsWords(words(item), query)));
  return { shown: sortBy(found, sort, of), tools: { list, search, onSearch: setSearch, filters, filter, onFilter: setFilter } };
}
