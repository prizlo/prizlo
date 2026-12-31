import fs from 'node:fs';
import path from 'node:path';
import type { VirtualFileMap } from '@prizlo/core';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.prizlo',
  '.prizlo-cache',
  '.wrangler',
  '__pycache__',
  '.venv',
  'venv',
]);

const ALLOWED_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs|py|json)$/i;

export function readRepoVirtualFiles(rootDir: string): VirtualFileMap {
  const files: VirtualFileMap = {};

  function walk(currentDir: string): void {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          walk(fullPath);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      if (!ALLOWED_EXT_RE.test(entry.name) && rel !== '.prizlo.overrides.json') continue;
      if (rel === 'package-lock.json' || rel === 'pnpm-lock.yaml' || rel === 'yarn.lock') {
        continue;
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > 512 * 1024) continue;
      files[rel] = fs.readFileSync(fullPath, 'utf8');
    }
  }

  walk(rootDir);
  return files;
}
