import 'katex/dist/katex.css';
import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';

import { PostHogPageView } from '@/components/providers/posthog-provider';
import { DocsRootProvider } from '@/components/providers/root-provider';
import { siteName, siteUrl } from '@/lib/site';

import './global.css';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    template: `%s | ${siteName}`,
    default: siteName,
  },
  icons: {
    icon: '/img/favicon.ico',
  },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <DocsRootProvider>{children}</DocsRootProvider>
        <Suspense fallback={null}>
          <PostHogPageView />
        </Suspense>
      </body>
    </html>
  );
}
