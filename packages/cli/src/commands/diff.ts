import fs from 'node:fs';
import path from 'node:path';
import { diffContracts, formatDiffMarkdown, parseContractLock } from '@prizlo/contract';

export interface DiffOptions {
  cwd: string;
  basePath: string;
  headPath?: string;
}

export function runDiffCommand(options: DiffOptions): {
  breakingCount: number;
  nonBreakingCount: number;
  markdown: string;
} {
  const headPath = options.headPath ?? path.join(options.cwd, '.prizlo/dist/contract-lock.json');
  if (!fs.existsSync(options.basePath)) {
    throw new Error(`Base lockfile not found: ${options.basePath}`);
  }
  if (!fs.existsSync(headPath)) {
    throw new Error(`Head lockfile not found: ${headPath}. Run "prizlo build" first.`);
  }

  const base = parseContractLock(fs.readFileSync(options.basePath, 'utf8'));
  const head = parseContractLock(fs.readFileSync(headPath, 'utf8'));
  const diff = diffContracts(base, head);
  return {
    breakingCount: diff.breakingCount,
    nonBreakingCount: diff.nonBreakingCount,
    markdown: formatDiffMarkdown(diff),
  };
}
