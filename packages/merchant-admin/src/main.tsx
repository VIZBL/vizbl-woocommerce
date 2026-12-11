import { configureClient } from '@vizbl/admin-api/client';
import { createHashHistory, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import { apiAddress, authorization, merchantTabStorage, shopBridge, wordPressSite } from './platform';
import { makeRouter } from './router';
import './theme.css';

const mount = document.getElementById('root');
if (!mount) throw new Error('Missing app root');
const bootstrap = document.querySelector<HTMLMetaElement>('meta[name="merchant-bootstrap"]')?.content;
const basepath = document.querySelector<HTMLMetaElement>('meta[name="merchant-basepath"]')?.content;
if (bootstrap) {
  const location = new URL(window.location.href);
  location.searchParams.delete('signed_payload_jwt');
  location.pathname = `${basepath ?? ''}/`;
  window.history.replaceState(window.history.state, '', location);
}
const wordpress = wordPressSite();
configureClient({
  locate: apiAddress(wordpress),
  authorization: authorization({ shopify: shopBridge(), wordpress, bootstrap, storage: basepath === '/bigcommerce/app' ? merchantTabStorage() : undefined }),
});
createRoot(mount).render(
  <StrictMode>
    {/* WordPress keeps the page's own address, so the admin's screens live in the hash. */}
    <RouterProvider router={makeRouter({ basepath, history: wordpress ? createHashHistory() : undefined })} />
  </StrictMode>,
);
