import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PrizloManifest } from '@prizlo/core';

export interface PortalRenderOptions {
  title?: string;
  githubOrg?: string;
  githubTeam?: string;
}

const CF_MAX_FILE_BYTES = 25 * 1024 * 1024;
const CF_MAX_FILE_COUNT = 20_000;

export function resolveBuiltAppDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(here, 'app'), path.resolve(here, '../dist/app')];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  throw new Error(
    `Missing built @prizlo/ui static app bundle (checked: ${candidates.join(', ')}). Run "pnpm --filter @prizlo/ui build".`,
  );
}

export function buildPrizloConfigScript(
  manifest: PrizloManifest,
  options: PortalRenderOptions = {},
): string {
  const payload = {
    manifest,
    meta: {
      title: options.title ?? 'Prizlo API Hub',
      githubOrg: options.githubOrg,
      githubTeam: options.githubTeam,
    },
  };
  const safeJson = JSON.stringify(payload).replaceAll('<', '\\u003c');
  return `window.__PRIZLO_BOOT__ = ${safeJson};\n`;
}

export function assertCloudflareAssetLimits(siteDir: string): {
  fileCount: number;
  largestBytes: number;
} {
  let fileCount = 0;
  let largestBytes = 0;

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        fileCount += 1;
        const size = fs.statSync(full).size;
        if (size > largestBytes) largestBytes = size;
        if (size > CF_MAX_FILE_BYTES) {
          throw new Error(`Asset exceeds Cloudflare 25 MB limit: ${full} (${size} bytes)`);
        }
      }
    }
  }

  walk(siteDir);
  if (fileCount > CF_MAX_FILE_COUNT) {
    throw new Error(`Asset count ${fileCount} exceeds Cloudflare 20,000 file limit`);
  }
  return { fileCount, largestBytes };
}

export function writePrizloStaticSite(
  siteDir: string,
  manifest: PrizloManifest,
  llmsApiTxt: string,
  options: PortalRenderOptions = {},
): { files: string[]; totalBytes: number } {
  const appDir = resolveBuiltAppDir();
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(siteDir, { recursive: true });
  fs.cpSync(appDir, siteDir, { recursive: true });

  fs.writeFileSync(
    path.join(siteDir, 'prizlo-config.js'),
    buildPrizloConfigScript(manifest, options),
    'utf8',
  );
  fs.writeFileSync(path.join(siteDir, 'llms-api.txt'), llmsApiTxt, 'utf8');

  const files: string[] = [];
  let totalBytes = 0;
  function collect(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        collect(full);
      } else if (entry.isFile()) {
        files.push(path.relative(siteDir, full));
        totalBytes += fs.statSync(full).size;
      }
    }
  }
  collect(siteDir);
  assertCloudflareAssetLimits(siteDir);
  return { files: files.sort(), totalBytes };
}
