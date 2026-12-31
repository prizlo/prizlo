import fs from 'node:fs';
import path from 'node:path';
import * as prompts from '@clack/prompts';
import { BUILT_IN_SCANNERS } from '@prizlo/core';
import { readRepoVirtualFiles } from '../fs/readRepo.js';

export interface InitOptions {
  cwd: string;
  yes?: boolean;
  githubOrg?: string;
  githubTeam?: string;
  stageUrl?: string;
}

export async function runInitCommand(options: InitOptions): Promise<void> {
  const files = readRepoVirtualFiles(options.cwd);
  const detected = BUILT_IN_SCANNERS.find((s) => s.detect(files))?.id ?? 'express';

  let githubOrg = options.githubOrg ?? 'your-org';
  let githubTeam = options.githubTeam ?? 'engineering';
  let stageUrl = options.stageUrl ?? 'https://stage-api.example.com';

  if (!options.yes) {
    prompts.intro('Prizlo Setup (< 2 min)');
    const orgInput = await prompts.text({
      message: 'GitHub Organization slug allowed to access this portal:',
      placeholder: githubOrg,
      defaultValue: githubOrg,
    });
    if (prompts.isCancel(orgInput)) process.exit(0);
    githubOrg = String(orgInput);

    const teamInput = await prompts.text({
      message: 'GitHub Team slug allowed to access this portal:',
      placeholder: githubTeam,
      defaultValue: githubTeam,
    });
    if (prompts.isCancel(teamInput)) process.exit(0);
    githubTeam = String(teamInput);

    const stageInput = await prompts.text({
      message: 'Staging API origin (Production URLs are hard-blocked):',
      placeholder: stageUrl,
      defaultValue: stageUrl,
    });
    if (prompts.isCancel(stageInput)) process.exit(0);
    stageUrl = String(stageInput);
  }

  const config = {
    framework: detected,
    stageBasePath: '/stage',
    stageApiOrigin: stageUrl,
    githubOrg,
    githubTeam,
    mcpAllowMutations: false,
  };

  fs.writeFileSync(
    path.join(options.cwd, 'prizlo.config.json'),
    `${JSON.stringify(config, null, 2)}\n`,
    'utf8',
  );

  const wrangler = {
    name: 'prizlo-api-portal',
    main: '.prizlo/dist/worker.mjs',
    compatibility_date: '2026-12-01',
    workers_dev: true,
    preview_urls: false,
    assets: {
      directory: './.prizlo/site',
      binding: 'ASSETS',
      not_found_handling: 'single-page-application',
      run_worker_first: true,
    },
    vars: {
      STAGE_API_ORIGIN: stageUrl,
      GITHUB_ORG: githubOrg,
      GITHUB_TEAM: githubTeam,
      MCP_ALLOW_MUTATIONS: 'false',
    },
  };

  fs.writeFileSync(
    path.join(options.cwd, 'wrangler.jsonc'),
    `${JSON.stringify(wrangler, null, 2)}\n`,
    'utf8',
  );

  const workflowDir = path.join(options.cwd, '.github/workflows');
  fs.mkdirSync(workflowDir, { recursive: true });
  fs.writeFileSync(
    path.join(workflowDir, 'prizlo.yml'),
    `name: Prizlo API Portal & Contract Guard

on:
  pull_request:
  push:
    branches: [develop, staging]

permissions:
  contents: read
  pull-requests: write

jobs:
  prizlo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: prizlo/prizlo-action@v1
        with:
          mode: \${{ github.event_name == 'pull_request' && 'pr-check' || 'deploy' }}
          stage-url: ${stageUrl}
          github-org: ${githubOrg}
          github-team: ${githubTeam}
          cloudflare-api-token: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          cloudflare-account-id: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
`,
    'utf8',
  );

  if (!options.yes) {
    prompts.outro(
      `Created prizlo.config.json (detected: ${detected}), wrangler.jsonc, and .github/workflows/prizlo.yml`,
    );
  }
}
