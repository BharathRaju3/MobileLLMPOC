import { useCallback, useState } from 'react';

import { useBack } from '@/hooks/use-back';

export interface Selection {
  active: boolean;
  /** Only what is on screen: nothing hidden by a search or filter is deleted unseen. */
  ids: string[];
  has: (id: string) => boolean;
  /** Pick or unpick. The first one starts the picking. */
  toggle: (id: string) => void;
  all: () => void;
  clear: () => void;
}

/** Picking several items of a list. `shown`: the ids that can be picked, in order. */
export function useSelection(shown: string[]): Selection {
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const clear = useCallback(() => setPicked(null), []);
  useBack(picked !== null, clear);
  return {
    active: picked !== null,
    ids: picked ? shown.filter((id) => picked.has(id)) : [],
    has: (id) => picked?.has(id) ?? false,
    toggle: (id) => {
      if (!shown.includes(id)) return;
      setPicked((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    },
    all: () => setPicked(new Set(shown)),
    clear,
  };
}
