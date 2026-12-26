import { type PeekoManifest, canonicalStringify } from '@peeko/core';

export function serializeContractLock(manifest: PeekoManifest): string {
  const normalized: PeekoManifest = {
    schemaVersion: manifest.schemaVersion,
    generatedAt: manifest.generatedAt,
    framework: manifest.framework,
    manifestSha256: manifest.manifestSha256,
    stageBasePath: manifest.stageBasePath,
    endpoints: manifest.endpoints,
  };
  return `${JSON.stringify(JSON.parse(canonicalStringify(normalized)), null, 2)}\n`;
}

export function parseContractLock(raw: string): PeekoManifest {
  const parsed = JSON.parse(raw) as Partial<PeekoManifest>;
  if (parsed.schemaVersion !== '1.0.0' || !Array.isArray(parsed.endpoints)) {
    throw new Error('Invalid Peeko contract-lock.json format');
  }
  return parsed as PeekoManifest;
}
