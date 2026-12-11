/**
 * The HTTP client every generated request function and hook calls (Kubb `importPath`). The admin
 * configures it once: where the API is and how to get the platform session for a request.
 * Failed requests throw ApiError, so TanStack Query sees them as errors with the server's body.
 */

type Method = 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE' | 'OPTIONS' | 'HEAD';

/** What a generated function passes for one request. */
export type RequestConfig<TData = unknown> = {
  baseURL?: string;
  url?: string;
  method?: Method;
  params?: object;
  data?: TData | FormData;
  responseType?: 'arraybuffer' | 'blob' | 'document' | 'json' | 'text' | 'stream';
  signal?: AbortSignal;
  headers?: [string, string][] | Record<string, string>;
};

export type ResponseConfig<TData = unknown> = {
  data: TData;
  status: number;
  statusText: string;
  headers: Headers;
};

/** A response outside 2xx; `body` is the server's error body when it sent JSON. */
export class ApiError<TBody = unknown> extends Error {
  constructor(
    readonly status: number,
    readonly body: TBody | null,
    readonly headers?: Headers,
  ) {
    super(ApiError.describe(status, body));
  }

  private static describe(status: number, body: unknown): string {
    const message = body !== null && typeof body === 'object' && 'message' in body ? body.message : undefined;
    return typeof message === 'string' ? message : `HTTP ${status}`;
  }
}

export type ResponseErrorConfig<TError = unknown> = ApiError<TError>;

export type Client = <TData, _TError = unknown, TVariables = unknown>(config: RequestConfig<TVariables>) => Promise<ResponseConfig<TData>>;

/** What signs a request: a bearer token, or a header of the platform's own (the WordPress REST nonce). */
export type Credential = string | { header: string; value: string };

export interface ClientSettings {
  /** Where an API path is served. The app's own host serves it as it is; WordPress serves it under its REST base. */
  locate: (path: string) => string;
  /** The platform session for one request; App Bridge mints a fresh token each time. Null sends none. */
  authorization: () => Promise<Credential | null>;
}

let settings: ClientSettings = { locate: (path) => path, authorization: async () => null };

/** Point the generated client at the API and the platform session. */
export function configureClient(next: ClientSettings): void {
  settings = next;
}

const JSON_TYPE = /^application\/([a-z.+-]+\+)?json/i;

function queryString(params: object | undefined): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) search.append(key, String(item));
  }
  return search.toString();
}

/** The address with its query; WordPress without pretty permalinks already keeps the route in one. */
function withQuery({ address, query }: { address: string; query: string }): string {
  if (!query) return address;
  return `${address}${address.includes('?') ? '&' : '?'}${query}`;
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const type = response.headers.get('content-type') ?? '';
  return JSON_TYPE.test(type) ? response.json() : response.text();
}

export const client: Client = async <TData, _TError = unknown, TVariables = unknown>(config: RequestConfig<TVariables>): Promise<ResponseConfig<TData>> => {
  const credential = await settings.authorization();
  const headers = new Headers(config.headers);
  if (typeof credential === 'string') headers.set('authorization', `Bearer ${credential}`);
  else if (credential) headers.set(credential.header, credential.value);
  const body = config.data === undefined ? undefined : config.data instanceof FormData ? config.data : JSON.stringify(config.data);
  if (typeof body === 'string') headers.set('content-type', 'application/json');
  const address = `${config.baseURL ?? ''}${settings.locate(config.url ?? '')}`;
  const response = await fetch(withQuery({ address, query: queryString(config.params) }), {
    method: config.method ?? 'GET',
    headers,
    body,
    signal: config.signal,
  });
  const data = await readBody(response);
  if (!response.ok) throw new ApiError(response.status, data, response.headers);
  // The generated function names the type its operation returns; the schema is the server's.
  return { data: data as TData, status: response.status, statusText: response.statusText, headers: response.headers };
};

export default client;
