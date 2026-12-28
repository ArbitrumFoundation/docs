'use client';

import { RootProvider } from 'fumadocs-ui/provider/next';
import { lazy, type ReactNode } from 'react';

// A separate chunk that Fumadocs preloads after the page renders, like the
// default dialog it replaces.
const SearchDialog = lazy(() => import('@/components/search-dialog'));

export function DocsRootProvider({ children }: { children: ReactNode }) {
  return (
    <RootProvider theme={{ hotKey: false }} search={{ SearchDialog }}>
      {children}
    </RootProvider>
  );
}
