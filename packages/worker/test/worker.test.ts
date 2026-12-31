import type { PrizloManifest } from '@prizlo/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertMcpCallAllowed,
  assertSafeStageOrigin,
  createPrizloWorker,
  mintMcpToken,
  stripPortalCookies,
} from '../src/index.js';

const testManifest: PrizloManifest = {
  schemaVersion: '1.0.0',
  generatedAt: '2026-12-26T00:00:00.000Z',
  framework: 'express',
  manifestSha256: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
  stageBasePath: '/stage',
  endpoints: [
    {
      id: 'GET:/groups/{id}',
      module: 'groups',
      summary: 'Get group',
      method: 'GET',
      path: '/groups/{id}',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes/groups.ts',
      params: [{ name: 'id', location: 'path', required: true, type: 'string' }],
    },
    {
      id: 'DELETE:/groups/{id}',
      module: 'groups',
      summary: 'Delete group',
      method: 'DELETE',
      path: '/groups/{id}',
      requiresAuth: true,
      allowMcpMutation: false,
      sourceFile: 'routes/groups.ts',
      params: [{ name: 'id', location: 'path', required: true, type: 'string' }],
    },
  ],
};

const SECRET = 'test-secret-key-at-least-32-chars-long!!';
const baseEnv = {
  STAGE_API_ORIGIN: 'https://stage-api.example.com',
  GITHUB_ORG: 'prizlo',
  GITHUB_TEAM: 'core',
  GITHUB_CLIENT_ID: 'gh-client-id',
  GITHUB_CLIENT_SECRET: 'gh-client-secret',
  PRIZLO_SESSION_SECRET: SECRET,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('@prizlo/worker OWASP 5-lock guards & 3-tool MCP', () => {
  it('blocks production URLs, read-only mutations, and strips portal cookies', () => {
    expect(() => assertSafeStageOrigin('https://api.example.com')).toThrow(/production/i);
    expect(() => assertSafeStageOrigin('https://example.com/prod/v1')).toThrow(/production/i);
    expect(assertSafeStageOrigin('https://stage-api.example.com').origin).toBe(
      'https://stage-api.example.com',
    );

    expect(() => assertMcpCallAllowed(testManifest.endpoints[0])).not.toThrow();
    expect(() => assertMcpCallAllowed(testManifest.endpoints[1])).toThrow(/Read-only/i);
    expect(() => assertMcpCallAllowed(testManifest.endpoints[1], 'true')).not.toThrow();

    expect(stripPortalCookies('prizlo_session=x; CF_Authorization=y; theme=dark')).toBe(
      'theme=dark',
    );
  });

  it('rejects non-team GitHub members with 403 and allows active team members with 302 session cookie', async () => {
    const worker = createPrizloWorker(testManifest, '# llms');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/oauth/access_token')) {
          return new Response(JSON.stringify({ access_token: 'gho_123' }), { status: 200 });
        }
        if (url === 'https://api.github.com/user') {
          return new Response(JSON.stringify({ login: 'outsider' }), { status: 200 });
        }
        if (url.includes('/memberships/outsider')) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response('unexpected', { status: 500 });
      }),
    );

    const denied = await worker.fetch(
      new Request('https://portal.example.com/auth/callback?code=abc'),
      baseEnv,
    );
    expect(denied.status).toBe(403);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/oauth/access_token')) {
          return new Response(JSON.stringify({ access_token: 'gho_123' }), { status: 200 });
        }
        if (url === 'https://api.github.com/user') {
          return new Response(JSON.stringify({ login: 'alice' }), { status: 200 });
        }
        if (url.includes('/memberships/alice')) {
          return new Response(JSON.stringify({ state: 'active' }), { status: 200 });
        }
        return new Response('unexpected', { status: 500 });
      }),
    );

    const allowed = await worker.fetch(
      new Request('https://portal.example.com/auth/callback?code=abc'),
      baseEnv,
    );
    expect(allowed.status).toBe(302);
    expect(allowed.headers.get('set-cookie')).toContain('prizlo_session=');
  });

  it('serves 3 meta-tools over stateless /mcp, enforces auth, blocks mutations, and frames Stage responses', async () => {
    const worker = createPrizloWorker(testManifest, '# llms');

    const unauth = await worker.fetch(
      new Request('https://portal.example.com/mcp', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
      baseEnv,
    );
    expect(unauth.status).toBe(401);

    const { token } = await mintMcpToken('alice', 'prizlo', 'core', SECRET);

    const listRes = await worker.fetch(
      new Request('https://portal.example.com/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      }),
      baseEnv,
    );
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toEqual([
      'search_endpoints',
      'get_endpoint_schema',
      'call_stage_endpoint',
    ]);

    const blockedMut = await worker.fetch(
      new Request('https://portal.example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'call_stage_endpoint', arguments: { endpointId: 'DELETE:/groups/{id}' } },
        }),
      }),
      baseEnv,
    );
    const blockedJson = (await blockedMut.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(blockedJson.result.isError).toBe(true);
    expect(blockedJson.result.content[0].text).toMatch(/Read-only/i);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 'g1', name: 'Core' }), { status: 200 })),
    );
    const readCall = await worker.fetch(
      new Request('https://portal.example.com/mcp', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: {
            name: 'call_stage_endpoint',
            arguments: { endpointId: 'GET:/groups/{id}', pathParams: { id: 'g1' } },
          },
        }),
      }),
      baseEnv,
    );
    const readJson = (await readCall.json()) as {
      result: { content: Array<{ text: string }> };
    };
    const framed = JSON.parse(readJson.result.content[0].text) as {
      notice: string;
      untrusted_stage_api_response: { id: string };
    };
    expect(framed.notice).toContain('UNTRUSTED_EXTERNAL_STAGE_API_DATA');
    expect(framed.untrusted_stage_api_response.id).toBe('g1');

    const methodNotAllowed = await worker.fetch(
      new Request('https://portal.example.com/mcp', { method: 'GET' }),
      baseEnv,
    );
    expect(methodNotAllowed.status).toBe(405);
    expect(methodNotAllowed.headers.get('allow')).toContain('POST');
  });

  it('answers Hoppscotch /backend/graphql probe and serves RFC 9728 OAuth 2.1 metadata', async () => {
    const worker = createPrizloWorker(testManifest, '# llms');
    const gqlRes = await worker.fetch(
      new Request('https://portal.example.com/backend/graphql', { method: 'POST' }),
      baseEnv,
    );
    expect(await gqlRes.json()).toEqual({ errors: [{ message: 'auth/cookies_not_found' }] });

    const wellKnown = await worker.fetch(
      new Request('https://portal.example.com/.well-known/oauth-protected-resource'),
      baseEnv,
    );
    expect(await wellKnown.json()).toMatchObject({
      resource: 'https://portal.example.com/mcp',
    });
  });
});
