import { canonicalStringify, computeSha256Hex } from './hash.js';
import { expressScanner } from './scanners/express.js';
import { fastapiScanner } from './scanners/fastapi.js';
import { nextjsScanner } from './scanners/nextjs.js';
import { applyInlineAndFileOverrides } from './scanners/overrides.js';
import type {
  FrameworkKind,
  PrizloEndpoint,
  PrizloManifest,
  PrizloScanner,
  ScanOptions,
  VirtualFileMap,
} from './types.js';

export type {
  FrameworkKind,
  HttpMethod,
  PrizloEndpoint,
  PrizloManifest,
  PrizloOverrideEntry,
  PrizloOverridesFile,
  PrizloParam,
  PrizloScanner,
  ScanOptions,
  VirtualFileMap,
} from './types.js';
export { canonicalStringify, computeSha256Hex } from './hash.js';
export { toHoppscotchBundle } from './generators/hoppscotch.js';
export type { HoppscotchBundle } from './generators/hoppscotch.js';

export const BUILT_IN_SCANNERS: PrizloScanner[] = [expressScanner, nextjsScanner, fastapiScanner];

export async function scanVirtualFiles(
  files: VirtualFileMap,
  options: ScanOptions = {},
): Promise<PrizloManifest> {
  const allScanners = [...BUILT_IN_SCANNERS, ...(options.extraScanners ?? [])];
  const requested = options.framework ?? 'auto';
  const activeScanners =
    requested === 'auto' || requested === 'mixed'
      ? allScanners.filter((s) => s.detect(files))
      : allScanners.filter((s) => s.id === requested);

  const rawEndpoints: PrizloEndpoint[] = [];
  for (const scanner of activeScanners) {
    rawEndpoints.push(...scanner.scan(files));
  }

  const endpoints = applyInlineAndFileOverrides(rawEndpoints, files);
  const detectedIds = activeScanners.map((s) => s.id);
  let framework: FrameworkKind = 'express';
  if (detectedIds.length > 1) framework = 'mixed';
  else if (detectedIds[0] === 'nextjs') framework = 'nextjs';
  else if (detectedIds[0] === 'fastapi') framework = 'fastapi';
  else if (detectedIds[0] === 'express') framework = 'express';

  const manifestSha256 = await computeSha256Hex(canonicalStringify(endpoints));

  return {
    schemaVersion: '1.0.0',
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    framework,
    manifestSha256,
    stageBasePath: options.stageBasePath ?? '/stage',
    endpoints,
  };
}
