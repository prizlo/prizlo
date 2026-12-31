import fs from 'node:fs';
import path from 'node:path';
import { parseContractLock } from '@prizlo/contract';
import { assertSafeStageOrigin } from '@prizlo/worker';

const EMBEDDED_JWT_REGEX = /Bearer\s+eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

export function runVerifyCommand(cwd: string): {
  endpointCount: number;
  manifestSha256: string;
} {
  const distDir = path.join(cwd, '.prizlo/dist');
  const lockPath = path.join(distDir, 'contract-lock.json');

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
  if (EMBEDDED_JWT_REGEX.test(serialized)) {
    throw new Error('Embedded Bearer JWT detected in generated Prizlo manifest.');
  }

  const siteConfigPath = path.join(cwd, '.prizlo/site/prizlo-config.js');
  if (fs.existsSync(siteConfigPath)) {
    const cfgText = fs.readFileSync(siteConfigPath, 'utf8');
    if (EMBEDDED_JWT_REGEX.test(cfgText)) {
      throw new Error('Embedded Bearer JWT detected in generated static portal config.');
    }
  }

  return {
    endpointCount: manifest.endpoints.length,
    manifestSha256: manifest.manifestSha256,
  };
}
