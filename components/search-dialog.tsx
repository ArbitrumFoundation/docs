'use client';

import type { SortedResult } from 'fumadocs-core/search';
import { useDocsSearch } from 'fumadocs-core/search/client';
import { fetchClient } from 'fumadocs-core/search/client/fetch';
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SearchItemType,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search';
import type { SearchLink } from 'fumadocs-ui/contexts/search';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { isUntrackedPath, sanitizeSearchQuery, trackEvent } from '@/lib/analytics';

/** A result list and where it came from. */
type Search = { query: string; path: string; results: SortedResult[] };

type Tracker = {
  /** The query each result array answers. The fetch client caches one per query. */
  queryOf: WeakMap<SortedResult[], string>;
  /** Whether the reader has typed in this visit. */
  typed: boolean;
  /** Path of the page the text in the box was last typed on. */
  typedOn: string;
  /** The last list shown in this visit for the text in the box. */
  search: Search | null;
  /** Path of the page the dialog was opened on. */
  openedOn: string;
  /** Whether this visit to the dialog has sent its event. */
  sent: boolean;
};

const createTracker = (): Tracker => ({
  queryOf: new WeakMap(),
  typed: false,
  typedOn: '',
  search: null,
  openedOn: '',
  sent: false,
});

/** Pages a result list covers. Headings and text matches belong to a page. */
const countPages = (results: SortedResult[]): number =>
  new Set(results.map((result) => result.url.split('#')[0])).size;

const toSearch = (tracker: Tracker, results: SortedResult[]): Search | null => {
  const query = tracker.queryOf.get(results);
  if (query === undefined) return null;
  return { query, path: tracker.typedOn, results };
};

const noteTyping = (tracker: Tracker) => {
  tracker.typed = true;
  tracker.typedOn = window.location.pathname;
};

/**
 * Records a list on screen in the open dialog once it answers the text in the
 * box and the reader typed in this visit. A list left from an earlier visit is
 * not a search.
 */
const noteShown = (tracker: Tracker, data: unknown, text: string) => {
  if (!tracker.typed || !Array.isArray(data)) return;
  const search = toSearch(tracker, data);
  if (search && search.query === text) tracker.search = search;
};

const send = (
  tracker: Tracker,
  search: Search,
  clicked: { url: string; position: number } | null,
  transport?: 'sendBeacon'
) => {
  tracker.sent = true;
  if (isUntrackedPath(tracker.openedOn) || isUntrackedPath(search.path)) return;
  const query = sanitizeSearchQuery(search.query);
  if (!query) return;
  trackEvent(
    'docs_search',
    {
      // The page the query was typed on, even if the reader has since moved
      // with the dialog open. Origin and path only, so nothing needs masking.
      $current_url: window.location.origin + search.path,
      $pathname: search.path,
      query,
      result_count: countPages(search.results),
      clicked: clicked !== null,
      clicked_url: clicked?.url ?? null,
      clicked_position: clicked?.position ?? null,
    },
    transport
  );
};

const sendClick = (
  tracker: Tracker,
  results: SortedResult[],
  item: Exclude<SearchItemType, { type: 'action' }>
) => {
  const search = toSearch(tracker, results);
  if (tracker.sent || !tracker.typed || !search) return;
  send(tracker, search, {
    url: item.url,
    position: results.findIndex((result) => result.id === item.id) + 1,
  });
};

const startVisit = (tracker: Tracker) => {
  tracker.openedOn = window.location.pathname;
  tracker.sent = false;
};

/**
 * Sends the visit's search if no click sent it, then clears the visit. Clearing
 * here rather than on open matters: on reopening, the layout effect that records
 * a list runs before the effect that starts the visit.
 */
const endVisit = (tracker: Tracker, transport?: 'sendBeacon') => {
  if (!tracker.sent && tracker.search) send(tracker, tracker.search, null, transport);
  tracker.sent = true;
  tracker.typed = false;
  tracker.typedOn = '';
  tracker.search = null;
};

/**
 * The default Fumadocs search dialog, plus one `docs_search` event per visit to
 * the dialog in which the reader typed and saw results: the last query they saw
 * results for, how many pages matched, and which result they opened, if any.
 */
export default function DocsSearchDialog({
  open,
  onOpenChange,
  links = [],
}: SharedProps & { links?: SearchLink[] }) {
  const [tracker] = useState(createTracker);

  const client = useMemo(() => {
    const inner = fetchClient();
    return {
      deps: inner.deps,
      async search(query: string) {
        const results = await inner.search(query);
        tracker.queryOf.set(results, query);
        return results;
      },
    };
  }, [tracker]);

  const { search, setSearch, query } = useDocsSearch({ client });

  // A layout effect runs as the list is committed, before the reader can click
  // it or leave the page.
  useLayoutEffect(() => {
    if (open) noteShown(tracker, query.data, search);
  }, [tracker, open, query.data, search]);

  const defaultItems = useMemo<SearchItemType[] | null>(
    () =>
      links.length === 0
        ? null
        : links.map(([name, url]) => ({ type: 'page', id: name, content: name, url })),
    [links]
  );

  // Opening starts a visit and closing ends it, whichever way the dialog closes
  // (Escape, the overlay, the close button or the hotkey).
  useEffect(() => {
    if (!open) return;
    startVisit(tracker);
    const onPageHide = () => endVisit(tracker, 'sendBeacon');
    // A page restored from the back/forward cache with the dialog open starts a
    // new visit; the one before it ended on pagehide.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) startVisit(tracker);
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      endVisit(tracker);
    };
  }, [tracker, open]);

  const onSearchChange = (text: string) => {
    noteTyping(tracker);
    setSearch(text);
  };

  // Sent here rather than on close, before the router has moved to the result,
  // so the event carries the page the search was made on.
  const onSelect = (item: SearchItemType) => {
    // Links shown on an empty box are not search results.
    if (item.type === 'action' || !Array.isArray(query.data)) return;
    sendClick(tracker, query.data, item);
  };

  return (
    <SearchDialog
      open={open}
      onOpenChange={onOpenChange}
      search={search}
      onSearchChange={onSearchChange}
      onSelect={onSelect}
      isLoading={query.isLoading}
    >
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList items={query.data !== 'empty' ? query.data : defaultItems} />
      </SearchDialogContent>
    </SearchDialog>
  );
}
