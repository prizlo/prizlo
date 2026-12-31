import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runBuildCommand } from '../src/commands/build.js';
import { startDevServer } from '../src/commands/dev.js';
import { runDiffCommand } from '../src/commands/diff.js';
import { runDoctorCommand } from '../src/commands/doctor.js';
import { runInitCommand } from '../src/commands/init.js';
import { runVerifyCommand } from '../src/commands/verify.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');

describe('prizlo CLI end-to-end', () => {
  it('runs init, build, verify, and diff across all 3 fixture frameworks with native Prizlo UI', async () => {
    for (const fixture of ['express-zod', 'nextjs-app', 'fastapi-pydantic']) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `prizlo-${fixture}-`));
      try {
        fs.cpSync(path.join(ROOT, 'fixtures', fixture), tmp, { recursive: true });
        await runInitCommand({
          cwd: tmp,
          yes: true,
          githubOrg: 'prizlo',
          githubTeam: 'core',
          stageUrl: 'https://stage-api.example.com',
        });
        expect(fs.existsSync(path.join(tmp, 'prizlo.config.json'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, 'wrangler.jsonc'))).toBe(true);

        const workflowPath = path.join(tmp, '.github/workflows/prizlo.yml');
        expect(fs.existsSync(workflowPath)).toBe(true);
        const workflowText = fs.readFileSync(workflowPath, 'utf8');
        expect(workflowText).toContain('pull-requests: write');
        expect(workflowText).toContain('uses: prizlo/prizlo-action@v1');

        const buildRes = await runBuildCommand({ cwd: tmp });
        expect(buildRes.endpointCount).toBeGreaterThanOrEqual(2);
        expect(fs.existsSync(path.join(tmp, '.prizlo/dist/llms-api.txt'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/dist/contract-lock.json'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/dist/prizlo-worker-runtime.mjs'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/site/index.html'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/site/prizlo-config.js'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/site/assets'))).toBe(true);

        const html = fs.readFileSync(path.join(tmp, '.prizlo/site/index.html'), 'utf8');
        expect(html).toContain('/prizlo-config.js');
        expect(html).not.toMatch(/hoppscotch/i);

        const workerCode = fs.readFileSync(path.join(tmp, '.prizlo/dist/worker.mjs'), 'utf8');
        expect(workerCode).not.toContain("'@prizlo/worker'");
        expect(workerCode).toContain('./prizlo-worker-runtime.mjs');

        const workerMod = (await import(
          pathToFileURL(path.join(tmp, '.prizlo/dist/worker.mjs')).href
        )) as {
          default: { fetch: (req: Request, env: Record<string, unknown>) => Promise<Response> };
        };
        expect(typeof workerMod.default.fetch).toBe('function');

        const verifyRes = runVerifyCommand(tmp);
        expect(verifyRes.manifestSha256).toBe(buildRes.manifestSha256);

        const lockPath = path.join(tmp, '.prizlo/dist/contract-lock.json');
        const diffSame = runDiffCommand({ cwd: tmp, basePath: lockPath });
        expect(diffSame.breakingCount).toBe(0);

        const baseJson = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        const modifiedBase = path.join(tmp, 'base-lock.json');
        baseJson.endpoints.push({
          id: 'GET:/legacy',
          module: 'legacy',
          summary: 'Legacy',
          method: 'GET',
          path: '/legacy',
          requiresAuth: true,
          allowMcpMutation: false,
          sourceFile: 'legacy.ts',
          params: [],
        });
        fs.writeFileSync(modifiedBase, JSON.stringify(baseJson, null, 2));

        const diffBreaking = runDiffCommand({ cwd: tmp, basePath: modifiedBase });
        expect(diffBreaking.breakingCount).toBe(1);
        expect(diffBreaking.markdown).toContain('ROUTE_REMOVED');

        const doctorOk = runDoctorCommand(tmp);
        expect(doctorOk.ok).toBe(true);
        expect(doctorOk.checks.every((c) => c.status === 'pass')).toBe(true);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
  });

  it('starts built-in local dev server serving native Web UI, /llms-api.txt, and 3-tool /mcp', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prizlo-dev-test-'));
    try {
      fs.cpSync(path.join(ROOT, 'fixtures/express-zod'), tmp, { recursive: true });
      await runInitCommand({
        cwd: tmp,
        yes: true,
        githubOrg: 'prizlo',
        githubTeam: 'core',
        stageUrl: 'https://stage-api.example.com',
      });
      const srv = await startDevServer({ cwd: tmp, port: 0 });
      try {
        const uiRes = await fetch(`${srv.url}/`);
        expect(uiRes.status).toBe(200);
        const uiHtml = await uiRes.text();
        expect(uiHtml).toContain('/prizlo-config.js');
        expect(uiHtml).not.toMatch(/hoppscotch/i);

        const cfgRes = await fetch(`${srv.url}/prizlo-config.js`);
        expect(cfgRes.status).toBe(200);
        const cfgJs = await cfgRes.text();
        expect(cfgJs).toContain('window.__PRIZLO_BOOT__');

        const llmsRes = await fetch(`${srv.url}/llms-api.txt`);
        expect(llmsRes.status).toBe(200);
        const llmsText = await llmsRes.text();
        expect(llmsText).toContain('Prizlo');

        const mcpListRes = await fetch(`${srv.url}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
        });
        expect(mcpListRes.status).toBe(200);
        const mcpList = (await mcpListRes.json()) as {
          result: { tools: Array<{ name: string }> };
        };
        expect(mcpList.result.tools.map((t) => t.name)).toEqual([
          'search_endpoints',
          'get_endpoint_schema',
          'call_stage_endpoint',
        ]);
      } finally {
        await srv.close();
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('reports fail in doctor when stageApiOrigin targets a forbidden production URL', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prizlo-doctor-prod-'));
    try {
      fs.cpSync(path.join(ROOT, 'fixtures/express-zod'), tmp, { recursive: true });
      await runInitCommand({
        cwd: tmp,
        yes: true,
        githubOrg: 'prizlo',
        githubTeam: 'core',
        stageUrl: 'https://api.example.com',
      });
      const res = runDoctorCommand(tmp);
      expect(res.ok).toBe(false);
      const cfgCheck = res.checks.find((c) => c.name === 'prizlo.config.json');
      expect(cfgCheck?.status).toBe('fail');
      expect(cfgCheck?.detail).toMatch(/production/i);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
