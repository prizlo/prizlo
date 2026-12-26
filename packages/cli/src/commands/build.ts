import fs from 'node:fs';
import path from 'node:path';
import { generateLlmsApiTxt, serializeContractLock } from '@peeko/contract';
import { type ScanOptions, scanVirtualFiles, toHoppscotchBundle } from '@peeko/core';
import {
  buildPeekoSeedScript,
  ensureHoppscotchStaticUi,
  patchHoppscotchIndexHtml,
} from '@peeko/ui';
import { readRepoVirtualFiles } from '../fs/readRepo.js';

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
  const configPath = path.join(options.cwd, 'peeko.config.json');
  const fileConfig = fs.existsSync(configPath)
    ? (JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        framework?: ScanOptions['framework'];
        stageBasePath?: string;
      })
    : {};

  const files = readRepoVirtualFiles(options.cwd);
  const manifest = await scanVirtualFiles(files, {
    framework: options.framework ?? fileConfig.framework ?? 'auto',
    stageBasePath: options.stageBasePath ?? fileConfig.stageBasePath ?? '/stage',
  });

  const llmsTxt = generateLlmsApiTxt(manifest);
  const lockJson = serializeContractLock(manifest);
  const hoppBundle = toHoppscotchBundle(manifest, `Peeko (${path.basename(options.cwd)})`);

  const outDir = path.join(options.cwd, '.peeko/dist');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'peeko-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  fs.writeFileSync(path.join(outDir, 'llms-api.txt'), llmsTxt, 'utf8');
  fs.writeFileSync(path.join(outDir, 'contract-lock.json'), lockJson, 'utf8');
  fs.writeFileSync(
    path.join(outDir, 'hoppscotch-collection.json'),
    `${JSON.stringify(hoppBundle.collection, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(outDir, 'hoppscotch-environments.json'),
    `${JSON.stringify(hoppBundle.environments, null, 2)}\n`,
  );

  const workerEntry = `import { createPeekoWorker } from '@peeko/worker';
import manifest from './peeko-manifest.json' with { type: 'json' };
const llmsApiTxt = ${JSON.stringify(llmsTxt)};
export default createPeekoWorker(manifest, llmsApiTxt);
`;
  fs.writeFileSync(path.join(outDir, 'worker.mjs'), workerEntry, 'utf8');

  if (!options.jsonOnly) {
    const cacheRoot = path.join(options.cwd, '.peeko-cache');
    const cachedUiDir = await ensureHoppscotchStaticUi(cacheRoot);
    const siteDir = path.join(options.cwd, '.peeko/site');
    fs.rmSync(siteDir, { recursive: true, force: true });
    fs.cpSync(cachedUiDir, siteDir, { recursive: true });

    const indexPath = path.join(siteDir, 'index.html');
    const patchedHtml = patchHoppscotchIndexHtml(fs.readFileSync(indexPath, 'utf8'));
    fs.writeFileSync(indexPath, patchedHtml, 'utf8');
    fs.writeFileSync(
      path.join(siteDir, 'peeko-seed.js'),
      buildPeekoSeedScript(hoppBundle, manifest.manifestSha256),
      'utf8',
    );
    fs.writeFileSync(path.join(siteDir, 'llms-api.txt'), llmsTxt, 'utf8');
  }

  return {
    endpointCount: manifest.endpoints.length,
    manifestSha256: manifest.manifestSha256,
    outDir,
  };
}
