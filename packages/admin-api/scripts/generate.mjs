// Generates src/gen from the merchant API document (packages/cloud/openapi/openapi.internal.json):
// types, request functions, TanStack Query hooks and zod schemas. Run `pnpm api:generate` from the root.
import { fileURLToPath } from 'node:url';
import { build } from '@kubb/core';
import { pluginClient } from '@kubb/plugin-client';
import { pluginOas } from '@kubb/plugin-oas';
import { pluginReactQuery } from '@kubb/plugin-react-query';
import { pluginTs } from '@kubb/plugin-ts';
import { pluginZod } from '@kubb/plugin-zod';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const input = process.argv[2] ?? here('../../cloud/openapi/openapi.internal.json');
// Every generated request goes through our client (auth header, ApiError); responses are checked with the zod schemas.
const client = { importPath: '../../../client.ts', dataReturnType: 'data' };
const byTag = { type: 'tag', name: ({ group }) => group };

const result = await build({
  config: {
    root: here('..'),
    input: { path: input },
    // Absolute: Kubb resolves a relative output against the working directory, not `root`.
    output: { path: here('../src/gen'), clean: true, barrelType: 'named' },
    plugins: [
      pluginOas({ generators: [] }),
      pluginTs({ output: { path: './types' }, group: byTag }),
      pluginZod({ output: { path: './zod' }, group: byTag }),
      pluginClient({ output: { path: './clients' }, group: byTag, ...client, parser: 'zod', paramsType: 'object', pathParamsType: 'object' }),
      pluginReactQuery({ output: { path: './hooks' }, group: byTag, client, parser: 'zod', paramsType: 'object', pathParamsType: 'object', suspense: false }),
    ],
  },
});
const failures = [...result.failedPlugins].map(({ plugin, error }) => `${plugin.name}: ${error.message}`);
if (result.error) failures.push(result.error.message);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`admin-api: ${result.files.length} files in src/gen`);
