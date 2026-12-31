import fs from 'node:fs';
import path from 'node:path';
import { BUILT_IN_SCANNERS } from '@prizlo/core';
import { assertSafeStageOrigin } from '@prizlo/worker';
import { readRepoVirtualFiles } from '../fs/readRepo.js';

export interface DoctorCheck {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface DoctorResult {
  ok: boolean;
  checks: DoctorCheck[];
}

export function runDoctorCommand(cwd: string): DoctorResult {
  const checks: DoctorCheck[] = [];

  const major = Number(process.versions.node.split('.')[0]);
  checks.push(
    major >= 22
      ? { name: 'Node.js version', status: 'pass', detail: `v${process.versions.node} (>= 22)` }
      : {
          name: 'Node.js version',
          status: 'fail',
          detail: `v${process.versions.node} (requires Node >= 22)`,
        },
  );

  const files = readRepoVirtualFiles(cwd);
  const detected = BUILT_IN_SCANNERS.filter((s) => s.detect(files)).map((s) => s.id);
  checks.push(
    detected.length > 0
      ? {
          name: 'Framework detection',
          status: 'pass',
          detail: `Detected: ${detected.join(', ')}`,
        }
      : {
          name: 'Framework detection',
          status: 'warn',
          detail: 'No built-in framework detected (express, nextjs, fastapi)',
        },
  );

  const configPath = path.join(cwd, 'prizlo.config.json');
  if (!fs.existsSync(configPath)) {
    checks.push({
      name: 'prizlo.config.json',
      status: 'warn',
      detail: 'Missing prizlo.config.json (run "prizlo init")',
    });
  } else {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        stageApiOrigin?: string;
        githubOrg?: string;
        githubTeam?: string;
      };
      if (cfg.stageApiOrigin) {
        assertSafeStageOrigin(cfg.stageApiOrigin);
      }
      const orgTeam =
        cfg.githubOrg && cfg.githubTeam ? `${cfg.githubOrg}/${cfg.githubTeam}` : 'unset';
      checks.push({
        name: 'prizlo.config.json',
        status: 'pass',
        detail: `Valid config (team: ${orgTeam})`,
      });
    } catch (err) {
      checks.push({
        name: 'prizlo.config.json',
        status: 'fail',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const wranglerPath = path.join(cwd, 'wrangler.jsonc');
  checks.push(
    fs.existsSync(wranglerPath)
      ? { name: 'wrangler.jsonc', status: 'pass', detail: 'Present' }
      : {
          name: 'wrangler.jsonc',
          status: 'warn',
          detail: 'Missing wrangler.jsonc (run "prizlo init")',
        },
  );

  const workflowPath = path.join(cwd, '.github/workflows/prizlo.yml');
  checks.push(
    fs.existsSync(workflowPath)
      ? { name: 'GitHub Action workflow', status: 'pass', detail: 'Present' }
      : {
          name: 'GitHub Action workflow',
          status: 'warn',
          detail: 'Missing .github/workflows/prizlo.yml (run "prizlo init")',
        },
  );

  const lockPath = path.join(cwd, '.prizlo/dist/contract-lock.json');
  checks.push(
    fs.existsSync(lockPath)
      ? {
          name: 'Contract lockfile',
          status: 'pass',
          detail: 'Built (.prizlo/dist/contract-lock.json)',
        }
      : {
          name: 'Contract lockfile',
          status: 'warn',
          detail: 'Not built yet (run "prizlo build")',
        },
  );

  return {
    ok: !checks.some((c) => c.status === 'fail'),
    checks,
  };
}
