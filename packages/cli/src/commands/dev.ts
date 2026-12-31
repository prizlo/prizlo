import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { PrizloManifest } from '@prizlo/core';
import { type PrizloEnv, createPrizloWorker } from '@prizlo/worker';
import pc from 'picocolors';
import { runBuildCommand } from './build.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function createLocalAssetsBinding(siteDir: string): NonNullable<PrizloEnv['ASSETS']> {
  const resolvedRoot = path.resolve(siteDir);
  return {
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      const rawPathname = decodeURIComponent(url.pathname);
      const rel = rawPathname === '/' ? 'index.html' : rawPathname.replace(/^\/+/, '');
      let candidate = path.resolve(resolvedRoot, rel);

      if (!candidate.startsWith(resolvedRoot)) {
        return new Response('Forbidden', { status: 403 });
      }

      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        candidate = path.join(candidate, 'index.html');
      }

      if (!fs.existsSync(candidate)) {
        const spaIndex = path.join(resolvedRoot, 'index.html');
        if (!fs.existsSync(spaIndex)) {
          return new Response('Not Found (run "prizlo build" without --json-only for Web UI)', {
            status: 404,
          });
        }
        candidate = spaIndex;
      }

      const ext = path.extname(candidate).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      const body = fs.readFileSync(candidate);
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': contentType },
      });
    },
  };
}

async function readNodeRequestBody(req: http.IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export interface DevServerHandle {
  url: string;
  port: number;
  close(): Promise<void>;
}

export interface StartDevOptions {
  cwd: string;
  port?: number;
  jsonOnly?: boolean;
  skipBuild?: boolean;
}

export async function startDevServer(options: StartDevOptions): Promise<DevServerHandle> {
  const { cwd, port = 8787, jsonOnly = false, skipBuild = false } = options;

  if (!skipBuild) {
    await runBuildCommand({ cwd, jsonOnly });
  }

  const distDir = path.join(cwd, '.prizlo/dist');
  const siteDir = path.join(cwd, '.prizlo/site');
  const manifestPath = path.join(distDir, 'prizlo-manifest.json');
  const llmsPath = path.join(distDir, 'llms-api.txt');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as PrizloManifest;
  const llmsApiTxt = fs.readFileSync(llmsPath, 'utf8');

  const configPath = path.join(cwd, 'prizlo.config.json');
  const cfg = fs.existsSync(configPath)
    ? (JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        stageApiOrigin?: string;
        githubOrg?: string;
        githubTeam?: string;
        mcpAllowMutations?: boolean;
      })
    : {};

  const env: PrizloEnv = {
    ASSETS: createLocalAssetsBinding(siteDir),
    STAGE_API_ORIGIN: cfg.stageApiOrigin ?? 'https://stage-api.example.com',
    GITHUB_ORG: cfg.githubOrg ?? 'local',
    GITHUB_TEAM: cfg.githubTeam ?? 'local',
    MCP_ALLOW_MUTATIONS: String(Boolean(cfg.mcpAllowMutations)),
    DISABLE_AUTH: 'true',
  };

  const worker = createPrizloWorker(manifest, llmsApiTxt);

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? `127.0.0.1:${port}`;
      const targetUrl = `http://${host}${req.url ?? '/'}`;
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      const body = await readNodeRequestBody(req);
      const webReq = new Request(targetUrl, {
        method: req.method ?? 'GET',
        headers,
        body: body ? new Uint8Array(body) : undefined,
      });

      const webRes = await worker.fetch(webReq, env);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const resBuf = Buffer.from(await webRes.arrayBuffer());
      res.end(resBuf);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const boundPort = addr.port;
  const url = `http://127.0.0.1:${boundPort}`;

  return {
    url,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export async function runDevCommand(cwd: string, port = 8787): Promise<void> {
  const handle = await startDevServer({ cwd, port });
  console.log(pc.green(`Prizlo local dev server ready at ${handle.url}`));
  console.log(`  Web UI:      ${handle.url}`);
  console.log(`  MCP Server:  ${handle.url}/mcp`);
  console.log(`  LLM Summary: ${handle.url}/llms-api.txt`);
  console.log(
    pc.dim(
      'Localhost-only preview (auth disabled locally; Prod URLs still blocked). Press Ctrl+C to stop.',
    ),
  );

  const shutdown = () => {
    void handle.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
