import { type PrizloManifest, canonicalStringify } from '@prizlo/core';

export function serializeContractLock(manifest: PrizloManifest): string {
  const normalized: PrizloManifest = {
    schemaVersion: manifest.schemaVersion,
    generatedAt: manifest.generatedAt,
    framework: manifest.framework,
    manifestSha256: manifest.manifestSha256,
    stageBasePath: manifest.stageBasePath,
    endpoints: manifest.endpoints,
  };
  return `${JSON.stringify(JSON.parse(canonicalStringify(normalized)), null, 2)}\n`;
}

export function parseContractLock(raw: string): PrizloManifest {
  const parsed = JSON.parse(raw) as Partial<PrizloManifest>;
  if (parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.endpoints)) {
    throw new Error('Invalid Prizlo contract-lock.json format');
  }
  return parsed as PrizloManifest;
}
