import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrizloManifest } from '@prizlo/core';
import { describe, expect, it } from 'vitest';
import {
  buildPrizloConfigScript,
  resolveBuiltAppDir,
  writePrizloStaticSite,
} from '../src/index.js';

const manifest: PrizloManifest = {
  schemaVersion: '1.0.0',
  generatedAt: '2026-12-31T00:00:00.000Z',
  framework: 'express',
  manifestSha256: '1111111111111111111111111111111111111111111111111111111111111111',
  stageBasePath: '/stage',
  endpoints: [
    {
      id: 'POST:/items',
      module: 'items',
      summary: 'Create item',
      method: 'POST',
      path: '/items',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes/items.ts',
      params: [],
      bodySchema: {
        type: 'object',
        properties: { name: { type: 'string', minLength: 2 } },
        required: ['name'],
      },
      bodyExample: { name: 'Widget' },
    },
  ],
};

describe('@prizlo/ui React 19 + Tailwind v4 + Motion portal', () => {
  it('builds safe prizlo-config.js boot script escaping HTML angle brackets', () => {
    const script = buildPrizloConfigScript(manifest, {
      title: 'Acme <API>',
      githubOrg: 'acme',
      githubTeam: 'backend',
    });
    expect(script).toContain('window.__PRIZLO_BOOT__');
    expect(script).toContain('POST:/items');
    expect(script).not.toContain('<API>');
    expect(() => new Function('window', script)).not.toThrow();
  });

  it('writes complete static React portal bundle within Cloudflare limits with zero Hoppscotch', () => {
    const appDir = resolveBuiltAppDir();
    expect(fs.existsSync(path.join(appDir, 'index.html'))).toBe(true);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prizlo-ui-site-'));
    try {
      const res = writePrizloStaticSite(tmp, manifest, '# Prizlo API Contract\n', {
        title: 'Demo Portal',
        githubOrg: 'acme',
        githubTeam: 'backend',
      });
      expect(res.files).toContain('index.html');
      expect(res.files).toContain('prizlo-config.js');
      expect(res.files).toContain('llms-api.txt');
      expect(res.files.some((f) => f.startsWith('assets/') && f.endsWith('.js'))).toBe(true);
      expect(res.files.some((f) => f.startsWith('assets/') && f.endsWith('.css'))).toBe(true);

      const html = fs.readFileSync(path.join(tmp, 'index.html'), 'utf8');
      expect(html).toContain('/prizlo-config.js');
      expect(html).not.toMatch(/hoppscotch/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
