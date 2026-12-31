import path from 'node:path';
import pc from 'picocolors';
import { runBuildCommand } from './commands/build.js';
import { runDevCommand } from './commands/dev.js';
import { runDiffCommand } from './commands/diff.js';
import { runDoctorCommand } from './commands/doctor.js';
import { runInitCommand } from './commands/init.js';
import { runVerifyCommand } from './commands/verify.js';

const VERSION = '0.1.1';

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function printHelp(): void {
  console.log(`
prizlo v${VERSION}
Turn any backend repo into a $0 GitHub-Team-gated Web API UI, 3-tool MCP server, and PR contract guard.

Usage:
  prizlo init [--yes] [--org <slug>] [--team <slug>] [--stage-url <url>]
  prizlo build [--json-only] [--framework auto|express|nextjs|fastapi]
  prizlo dev [--port 8787]
  prizlo verify
  prizlo diff --base <contract-lock.json> [--head <contract-lock.json>] [--fail-on-breaking]
  prizlo doctor
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];
  const cwd = process.cwd();

  if (!command || command === '--help' || command === '-h') {
    printHelp();
    return;
  }
  if (command === '--version' || command === '-v') {
    console.log(VERSION);
    return;
  }

  if (command === 'init') {
    await runInitCommand({
      cwd,
      yes: args.includes('--yes'),
      githubOrg: getFlagValue(args, '--org'),
      githubTeam: getFlagValue(args, '--team'),
      stageUrl: getFlagValue(args, '--stage-url'),
    });
    return;
  }

  if (command === 'build') {
    const fw = getFlagValue(args, '--framework') as
      | 'auto'
      | 'express'
      | 'nextjs'
      | 'fastapi'
      | undefined;
    const res = await runBuildCommand({
      cwd,
      jsonOnly: args.includes('--json-only'),
      framework: fw,
    });
    console.log(
      pc.green(
        `prizlo build complete: ${res.endpointCount} endpoint(s) (sha256: ${res.manifestSha256.slice(0, 12)}) -> ${path.relative(cwd, res.outDir)}`,
      ),
    );
    return;
  }

  if (command === 'verify') {
    const res = runVerifyCommand(cwd);
    console.log(
      pc.green(
        `prizlo verify passed: ${res.endpointCount} endpoint(s), zero prod URLs, zero embedded secrets (sha256: ${res.manifestSha256.slice(0, 12)}).`,
      ),
    );
    return;
  }

  if (command === 'diff') {
    const baseArg = getFlagValue(args, '--base');
    if (!baseArg) {
      throw new Error('Missing required flag: --base <path/to/contract-lock.json>');
    }
    const headArg = getFlagValue(args, '--head');
    const res = runDiffCommand({
      cwd,
      basePath: path.resolve(cwd, baseArg),
      headPath: headArg ? path.resolve(cwd, headArg) : undefined,
    });
    console.log(res.markdown);
    if (args.includes('--fail-on-breaking') && res.breakingCount > 0) {
      process.exit(1);
    }
    return;
  }

  if (command === 'doctor') {
    const res = runDoctorCommand(cwd);
    for (const check of res.checks) {
      const badge =
        check.status === 'pass'
          ? pc.green('PASS')
          : check.status === 'warn'
            ? pc.yellow('WARN')
            : pc.red('FAIL');
      console.log(`${badge} ${check.name}: ${check.detail}`);
    }
    if (!res.ok) process.exit(1);
    return;
  }

  if (command === 'dev') {
    const port = Number(getFlagValue(args, '--port') ?? 8787);
    await runDevCommand(cwd, port);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((err) => {
  console.error(pc.red(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
