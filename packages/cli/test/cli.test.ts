import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBuildCommand } from '../src/commands/build.js';
import { runDiffCommand } from '../src/commands/diff.js';
import { runDoctorCommand } from '../src/commands/doctor.js';
import { runInitCommand } from '../src/commands/init.js';
import { runVerifyCommand } from '../src/commands/verify.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');

describe('prizlo CLI end-to-end', () => {
  it('runs init, build --json-only, verify, and diff across all 3 fixture frameworks', async () => {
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
        expect(fs.existsSync(path.join(tmp, '.github/workflows/prizlo.yml'))).toBe(true);

        const buildRes = await runBuildCommand({ cwd: tmp, jsonOnly: true });
        expect(buildRes.endpointCount).toBeGreaterThanOrEqual(2);
        expect(fs.existsSync(path.join(tmp, '.prizlo/dist/llms-api.txt'))).toBe(true);
        expect(fs.existsSync(path.join(tmp, '.prizlo/dist/contract-lock.json'))).toBe(true);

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
