import vm from 'node:vm';
import { type PeekoManifest, toHoppscotchBundle } from '@peeko/core';
import { describe, expect, it } from 'vitest';
import { buildPeekoSeedScript, patchHoppscotchIndexHtml } from '../src/index.js';

const manifest: PeekoManifest = {
  schemaVersion: '1.0.0',
  generatedAt: '2026-12-26T00:00:00.000Z',
  framework: 'express',
  manifestSha256: '1111111111111111111111111111111111111111111111111111111111111111',
  stageBasePath: '/stage',
  endpoints: [
    {
      id: 'GET:/items',
      module: 'items',
      summary: 'List items',
      method: 'GET',
      path: '/items',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes.ts',
      params: [],
    },
  ],
};

describe('@peeko/ui', () => {
  it('patches Hoppscotch index.html env placeholder and injects peeko-seed.js', () => {
    const html = `<html><head><script>globalThis.import_meta_env = JSON.parse('"import_meta_env_placeholder"')</script></head><body></body></html>`;
    const patched = patchHoppscotchIndexHtml(html);
    expect(patched).not.toContain('import_meta_env_placeholder');
    expect(patched).toContain('/backend/graphql');
    expect(patched).toContain('<script src="/peeko-seed.js"></script>');
  });

  it('seeds persistence.v1 localStorage and preserves personal collections and user creds', () => {
    const store = new Map<string, string>();
    const sandbox = {
      console,
      window: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, String(v)),
        },
      },
      document: {
        readyState: 'loading',
        addEventListener: () => {},
        getElementById: () => null,
      },
    };

    const bundle = toHoppscotchBundle(manifest, 'Peeko Test');
    vm.runInNewContext(buildPeekoSeedScript(bundle, manifest.manifestSha256), sandbox);

    const colls = JSON.parse(store.get('persistence.v1:restCollections') ?? '{}');
    expect(colls.json.data).toHaveLength(1);

    colls.json.data.push({
      v: 6,
      _ref_id: 'coll_custom',
      name: 'Personal',
      folders: [],
      requests: [],
    });
    store.set('persistence.v1:restCollections', JSON.stringify(colls));

    const envs = JSON.parse(store.get('persistence.v1:environments') ?? '{}');
    envs.json.data[0].variables[1].currentValue = 'dev@example.com';
    store.set('persistence.v1:environments', JSON.stringify(envs));

    vm.runInNewContext(
      buildPeekoSeedScript(
        bundle,
        '2222222222222222222222222222222222222222222222222222222222222222',
      ),
      sandbox,
    );

    const afterColls = JSON.parse(store.get('persistence.v1:restCollections') ?? '{}').json.data;
    expect(afterColls).toHaveLength(2);
    expect(afterColls[1].name).toBe('Personal');

    const afterEnvs = JSON.parse(store.get('persistence.v1:environments') ?? '{}').json.data;
    expect(afterEnvs[0].variables[1].currentValue).toBe('dev@example.com');
  });
});
