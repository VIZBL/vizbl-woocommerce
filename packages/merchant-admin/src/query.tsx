import { ApiError } from '@vizbl/admin-api/client';
import { errorBodySchema } from '@vizbl/admin-api/generated/zod/errorBodySchema';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Toaster, toast } from '@/components/ui/toast';
import { i18n } from './i18n';

const MAX_RETRY_DELAY = 60_000;

export function retryAfterMs(error: unknown, now = Date.now()): number | undefined {
  if (!(error instanceof ApiError) || error.status !== 429) return;
  const value = error.headers?.get('retry-after');
  if (!value) return;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

const CLIENT_ERROR = { min: 400, max: 499 } as const;

export function apiMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) return i18n.t('common.rateLimit');
    if (error.status === 401) return i18n.t('common.session');
    // A rejected request says what to fix (one error format, AGENTS.md); a server failure does not.
    const body = errorBodySchema.safeParse(error.body);
    if (error.status >= CLIENT_ERROR.min && error.status <= CLIENT_ERROR.max && body.success && body.data.message) return body.data.message;
  }
  return i18n.t('common.failed');
}

export function makeQueryClient() {
  // A burst of throttled requests shows one notice, refreshed in place, not a stack of them.
  const notify = (error: unknown) =>
    toast.add({ title: apiMessage(error), type: 'error', id: error instanceof ApiError && error.status === 429 ? 'rate-limit' : undefined });
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (!query.meta?.inlineError) notify(error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (!mutation.meta?.inlineError) notify(error);
      },
    }),
    defaultOptions: {
      queries: {
        retry: (failures, error) => failures < 1 && (!(error instanceof ApiError) || error.status === 429 || error.status >= 500),
        retryDelay: (_failure, error) => Math.min(retryAfterMs(error) ?? 1000, MAX_RETRY_DELAY),
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  });
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <Toaster>{children}</Toaster>
    </QueryClientProvider>
  );
}
