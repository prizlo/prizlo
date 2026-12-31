import fs from 'node:fs';
import path from 'node:path';
import { parseContractLock } from '@prizlo/contract';
import { assertSafeStageOrigin } from '@prizlo/worker';

export function runVerifyCommand(cwd: string): {
  endpointCount: number;
  manifestSha256: string;
} {
  const distDir = path.join(cwd, '.prizlo/dist');
  const lockPath = path.join(distDir, 'contract-lock.json');
  const envsPath = path.join(distDir, 'hoppscotch-environments.json');

  if (!fs.existsSync(lockPath)) {
    throw new Error('Missing .prizlo/dist/contract-lock.json. Run "prizlo build" first.');
  }

  const manifest = parseContractLock(fs.readFileSync(lockPath, 'utf8'));
  if (manifest.endpoints.length === 0) {
    throw new Error('Zero endpoints discovered. Check framework config or add @prizlo overrides.');
  }

  const configPath = path.join(cwd, 'prizlo.config.json');
  if (fs.existsSync(configPath)) {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { stageApiOrigin?: string };
    if (cfg.stageApiOrigin) {
      assertSafeStageOrigin(cfg.stageApiOrigin);
    }
  }

  const serialized = JSON.stringify(manifest);
  if (/https?:\/\/(?:api|prod|production)\./i.test(serialized)) {
    throw new Error('Production URL detected in generated Prizlo manifest.');
  }

  if (fs.existsSync(envsPath)) {
    const envs = JSON.parse(fs.readFileSync(envsPath, 'utf8')) as Array<{
      name: string;
      variables: Array<{
        key: string;
        secret: boolean;
        initialValue: string;
        currentValue: string;
      }>;
    }>;
    for (const env of envs) {
      for (const v of env.variables) {
        if (v.secret && (v.initialValue !== '' || v.currentValue !== '')) {
          throw new Error(`Secret variable "${v.key}" in "${env.name}" must be empty.`);
        }
      }
    }
  }

  return {
    endpointCount: manifest.endpoints.length,
    manifestSha256: manifest.manifestSha256,
  };
}
