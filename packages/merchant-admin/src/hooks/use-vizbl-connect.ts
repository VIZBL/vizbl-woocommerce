import { getVizblQueryKey, getVizblQueryOptions } from '@vizbl/admin-api/generated/hooks/Vizbl/useGetVizbl';
import { useStartVizblConnect } from '@vizbl/admin-api/generated/hooks/Vizbl/useStartVizblConnect';
import { useSyncVizbl } from '@vizbl/admin-api/generated/hooks/Vizbl/useSyncVizbl';
import type { VizblConnection } from '@vizbl/admin-api/generated/types/VizblConnection';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShop } from '../shop';

/** How often the connection is read while the consent popup is open. */
export const CONNECT_POLL_MS = 2000;
/** As long as the server keeps a started connection (vizbl-store-connect.ts): waiting longer could not end in one. */
const CONNECT_MAX_WAIT_MS = 30 * 60 * 1000;
const POPUP_NAME = 'vizbl-connect';
const POPUP_FEATURES = 'popup,width=520,height=720';

/** `ready`: the consent page is known, and opens at the next press (a browser blocked it outside of one). */
export type ConnectStatus = 'idle' | 'starting' | 'ready' | 'waiting' | 'blocked';

/**
 * The open consent popup of each running admin (its query client). The window is named, so a
 * Connect pressed on another screen would get the same popup back and blank it: every screen of
 * one admin shares the connection in progress instead.
 */
const openPopups = new WeakMap<QueryClient, Window>();

/** Connected, and the sync that follows the connection is done: every screen can show its result. */
function isConnectedAndSynced(connection: VizblConnection | undefined): boolean {
  if (!connection?.connected || !connection.connected_at || !connection.last_sync) return false;
  return Date.parse(connection.last_sync.at) >= Date.parse(connection.connected_at);
}

/**
 * Reads the connection until it is connected and synced (then closes the popup, refreshes every
 * screen and tells the merchant) or the popup is gone. One read at a time: the next is scheduled
 * once this one answered, so a slow answer is never cancelled by the next. It runs on its own, not
 * in a component: the button that started it disappears the moment the account shows as connected.
 */
function watchConnection({ client, popup, onDone, onConnected }: { client: QueryClient; popup: Window; onDone: () => void; onConnected: () => void }) {
  const startedAt = Date.now();
  const tick = async () => {
    // The callback page closes the popup itself once connected: only a read begun after that sees the end.
    const closedBefore = popup.closed;
    // a failed read is the query's own error (shown where the connection is shown); the next tick tries again
    await client.refetchQueries({ queryKey: getVizblQueryKey() });
    if (isConnectedAndSynced(client.getQueryData(getVizblQueryOptions().queryKey)?.connection)) {
      popup.close();
      onDone();
      void client.invalidateQueries();
      onConnected();
    } else if (closedBefore || Date.now() - startedAt > CONNECT_MAX_WAIT_MS) {
      onDone();
    } else {
      setTimeout(tick, CONNECT_POLL_MS);
    }
  };
  setTimeout(tick, CONNECT_POLL_MS);
}

/**
 * VZ-2298: connecting the account on a Vizbl consent page in a popup, watched until the connection
 * is made. Pressing again while the popup is open, on this screen or another, brings it back to
 * the front.
 *
 * A browser blocks a popup opened outside a click, so the popup is opened in the click itself and
 * pointed at the page once the server registered it. On Shopify the server may connect the store
 * at once, with no page at all: there nothing is opened before the answer, and a page the browser
 * then refuses to open waits for one more press.
 */
export function useVizblConnect({ onConnected }: { onConnected: () => void }) {
  const client = useQueryClient();
  const start = useStartVizblConnect();
  const sync = useSyncVizbl();
  const mayConnectAtOnce = useShop().platform === 'shopify';
  const [status, setStatus] = useState<ConnectStatus>('idle');
  /** The consent page that waits for a press to be opened. */
  const consentPage = useRef<string | null>(null);
  const mounted = useRef(false);
  // set in the effect itself: StrictMode runs it, cleans it up and runs it again
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const connect = useCallback(() => {
    const open = openPopups.get(client);
    if (open && !open.closed) {
      open.focus();
      return;
    }
    const show = (next: ConnectStatus) => {
      if (mounted.current) setStatus(next);
    };
    /**
     * Makes `popup` the connection in progress of this admin, so a press on any screen brings it
     * back instead of starting another; answers how to end it.
     */
    const claim = (popup: Window) => {
      openPopups.set(client, popup);
      // a connection the merchant started again since (in a new popup) is not this one's to end
      return () => {
        if (openPopups.get(client) !== popup) return;
        openPopups.delete(client);
        show('idle');
      };
    };
    /** Watches the connection made in `popup`, now pointed at the consent page. */
    const watch = ({ popup, done }: { popup: Window; done: () => void }) => {
      show('waiting');
      watchConnection({
        client,
        popup,
        onDone: done,
        onConnected: () => {
          // The popup's exchange had no Shopify session: a sync from here hands this one to the account.
          if (mayConnectAtOnce) sync.mutate();
          onConnected();
        },
      });
    };
    /** Opens the consent page now; a browser that refuses leaves it for the next press. */
    const openConsentPage = (url: string) => {
      const popup = window.open(url, POPUP_NAME, POPUP_FEATURES);
      if (!popup) {
        consentPage.current = url;
        return false;
      }
      consentPage.current = null;
      watch({ popup, done: claim(popup) });
      return true;
    };

    const waiting = consentPage.current;
    if (waiting) {
      if (!openConsentPage(waiting)) show('blocked');
      return;
    }

    if (mayConnectAtOnce) {
      show('starting');
      start.mutate(undefined, {
        onSuccess: (started) => {
          if (started.status === 'connected') {
            show('idle');
            void client.invalidateQueries();
            onConnected();
          } else if (!openConsentPage(started.consent_url)) show('ready');
        },
        onError: () => show('idle'),
      });
      return;
    }

    // A consent page is certain to follow: its window is opened now, in the click.
    const popup = window.open('about:blank', POPUP_NAME, POPUP_FEATURES);
    if (!popup) {
      show('blocked');
      return;
    }
    const done = claim(popup);
    show('starting');
    start.mutate(undefined, {
      onSuccess: (started) => {
        if (started.status === 'connected') {
          popup.close();
          done();
          void client.invalidateQueries();
          onConnected();
          return;
        }
        popup.location.href = started.consent_url;
        watch({ popup, done });
      },
      onError: () => {
        popup.close();
        done();
      },
    });
  }, [start, sync, client, onConnected, mayConnectAtOnce]);

  return { status, connect };
}
