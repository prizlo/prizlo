import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateLlmsApiTxt, serializeContractLock } from '@prizlo/contract';
import { type ScanOptions, scanVirtualFiles } from '@prizlo/core';
import { writePrizloStaticSite } from '@prizlo/ui';
import { readRepoVirtualFiles } from '../fs/readRepo.js';

function resolveWorkerRuntimePath(): string {
  if (typeof import.meta.resolve === 'function') {
    return fileURLToPath(import.meta.resolve('@prizlo/worker'));
  }
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const nm = path.join(dir, 'node_modules', '@prizlo', 'worker', 'dist', 'index.js');
    if (fs.existsSync(nm)) return nm;
    const mono = path.join(dir, 'worker', 'dist', 'index.js');
    if (fs.existsSync(mono)) return mono;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Could not locate @prizlo/worker runtime bundle.');
}

export interface BuildOptions {
  cwd: string;
  jsonOnly?: boolean;
  framework?: ScanOptions['framework'];
  stageBasePath?: string;
}

export async function runBuildCommand(options: BuildOptions): Promise<{
  endpointCount: number;
  manifestSha256: string;
  outDir: string;
}> {
  const configPath = path.join(options.cwd, 'prizlo.config.json');
  const fileConfig = fs.existsSync(configPath)
    ? (JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        framework?: ScanOptions['framework'];
        stageBasePath?: string;
        githubOrg?: string;
        githubTeam?: string;
      })
    : {};

  const files = readRepoVirtualFiles(options.cwd);
  const manifest = await scanVirtualFiles(files, {
    framework: options.framework ?? fileConfig.framework ?? 'auto',
    stageBasePath: options.stageBasePath ?? fileConfig.stageBasePath ?? '/stage',
  });

  const llmsTxt = generateLlmsApiTxt(manifest);
  const lockJson = serializeContractLock(manifest);

  const outDir = path.join(options.cwd, '.prizlo/dist');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'prizlo-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  fs.writeFileSync(path.join(outDir, 'llms-api.txt'), llmsTxt, 'utf8');
  fs.writeFileSync(path.join(outDir, 'contract-lock.json'), lockJson, 'utf8');

  // Copy self-contained @prizlo/worker runtime alongside worker.mjs so wrangler deploy
  // works in any repo (Python, Go, Rust, Node) without installing @prizlo/worker locally.
  const workerRuntimeSrc = resolveWorkerRuntimePath();
  fs.copyFileSync(workerRuntimeSrc, path.join(outDir, 'prizlo-worker-runtime.mjs'));

  const workerEntry = `import { createPrizloWorker } from './prizlo-worker-runtime.mjs';
import manifest from './prizlo-manifest.json' with { type: 'json' };
const llmsApiTxt = ${JSON.stringify(llmsTxt)};
export default createPrizloWorker(manifest, llmsApiTxt);
`;
  fs.writeFileSync(path.join(outDir, 'worker.mjs'), workerEntry, 'utf8');

  if (!options.jsonOnly) {
    const siteDir = path.join(options.cwd, '.prizlo/site');
    writePrizloStaticSite(siteDir, manifest, llmsTxt, {
      title: path.basename(options.cwd),
      githubOrg: fileConfig.githubOrg,
      githubTeam: fileConfig.githubTeam,
    });
  }

  return {
    endpointCount: manifest.endpoints.length,
    manifestSha256: manifest.manifestSha256,
    outDir,
  };
}
