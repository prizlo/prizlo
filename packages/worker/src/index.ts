import type { PrizloManifest } from '@prizlo/core';
import { type PrizloEnv, getActiveSession, handleGitHubAuthRoutes } from './auth/githubTeam.js';
import { handleMcpAuthRoutes } from './auth/mcpToken.js';
import { handleMcpRequest } from './mcp/server.js';
import { buildStageProxyRequest } from './proxy/stage.js';

export type { PrizloEnv } from './auth/githubTeam.js';
export {
  PROD_DENYLIST_REGEX,
  assertMcpCallAllowed,
  assertSafeStageOrigin,
  frameUntrustedApiResponse,
  stripPortalCookies,
} from './security/guards.js';
export { mintMcpToken, verifyMcpBearerToken } from './auth/mcpToken.js';
export { buildStageProxyRequest } from './proxy/stage.js';

function handleStaticHoppscotchBackend(request: Request): Response | null {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/backend/')) return null;

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (url.pathname === '/backend/graphql') {
    return new Response(JSON.stringify({ errors: [{ message: 'auth/cookies_not_found' }] }), {
      status: 200,
      headers,
    });
  }
  if (url.pathname === '/backend/v1/auth/providers') {
    return new Response(JSON.stringify({ providers: [] }), { status: 200, headers });
  }
  return new Response(JSON.stringify({ ok: true, mode: 'static' }), { status: 200, headers });
}

export function createPrizloWorker(manifest: PrizloManifest, llmsApiTxt: string) {
  return {
    async fetch(request: Request, env: PrizloEnv): Promise<Response> {
      const url = new URL(request.url);

      const authRes = await handleGitHubAuthRoutes(request, env);
      if (authRes) return authRes;

      const mcpAuthRes = await handleMcpAuthRoutes(request, env);
      if (mcpAuthRes) return mcpAuthRes;

      if (url.pathname === '/mcp') {
        return handleMcpRequest(request, env, manifest);
      }

      const backendRes = handleStaticHoppscotchBackend(request);
      if (backendRes) return backendRes;

      const session = await getActiveSession(request, env);
      if (!session) {
        if (url.pathname.startsWith(manifest.stageBasePath) || url.pathname === '/llms-api.txt') {
          return new Response('Unauthorized', { status: 401 });
        }
        return Response.redirect(`${url.origin}/auth/login`, 302);
      }

      if (url.pathname === '/llms-api.txt') {
        return new Response(llmsApiTxt, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'X-Prizlo-Manifest-Sha256': manifest.manifestSha256,
          },
        });
      }

      try {
        const proxyReq = buildStageProxyRequest(
          request,
          env.STAGE_API_ORIGIN,
          manifest.stageBasePath,
        );
        if (proxyReq) {
          return fetch(proxyReq);
        }
      } catch (err) {
        return new Response(err instanceof Error ? err.message : String(err), { status: 403 });
      }

      if (!env.ASSETS) {
        return new Response('Static assets binding missing', { status: 500 });
      }
      const assetRes = await env.ASSETS.fetch(request);
      const headers = new Headers(assetRes.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Referrer-Policy', 'no-referrer');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    },
  };
}
