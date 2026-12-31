import { signHmacJwt, verifyHmacJwt } from './crypto.js';
import { type PrizloEnv, getActiveSession } from './githubTeam.js';

export interface McpTokenPayload extends Record<string, unknown> {
  sub: string;
  org: string;
  team: string;
  aud: 'prizlo-mcp';
  exp: number;
}

const MCP_TOKEN_TTL_SEC = 60 * 60 * 24;

export async function mintMcpToken(
  subject: string,
  org: string,
  team: string,
  secret: string,
): Promise<{ token: string; expiresInSeconds: number }> {
  const token = await signHmacJwt(
    {
      sub: subject,
      org,
      team,
      aud: 'prizlo-mcp',
      exp: Math.floor(Date.now() / 1000) + MCP_TOKEN_TTL_SEC,
    },
    secret,
  );
  return { token, expiresInSeconds: MCP_TOKEN_TTL_SEC };
}

export async function verifyMcpBearerToken(
  request: Request,
  env: PrizloEnv,
): Promise<McpTokenPayload | null> {
  if (env.DISABLE_AUTH === 'true') {
    return {
      sub: 'local-dev',
      org: env.GITHUB_ORG || 'local',
      team: env.GITHUB_TEAM || 'local',
      aud: 'prizlo-mcp',
      exp: Math.floor(Date.now() / 1000) + MCP_TOKEN_TTL_SEC,
    };
  }
  if (!env.PRIZLO_SESSION_SECRET) return null;
  const auth = request.headers.get('authorization');
  if (!auth || !/^Bearer\s+/i.test(auth)) return null;
  const raw = auth.replace(/^Bearer\s+/i, '').trim();
  return verifyHmacJwt<McpTokenPayload>(raw, env.PRIZLO_SESSION_SECRET, 'prizlo-mcp');
}

export async function handleMcpAuthRoutes(
  request: Request,
  env: PrizloEnv,
): Promise<Response | null> {
  const url = new URL(request.url);

  if (url.pathname === '/.well-known/oauth-protected-resource') {
    return new Response(
      JSON.stringify({
        resource: `${url.origin}/mcp`,
        authorization_servers: [`${url.origin}`],
        scopes_supported: ['mcp:read'],
        bearer_methods_supported: ['header'],
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  if (url.pathname === '/auth/mcp-token' && request.method === 'POST') {
    const session = await getActiveSession(request, env);
    if (!session) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    if (!env.PRIZLO_SESSION_SECRET) {
      return new Response(JSON.stringify({ error: 'PRIZLO_SESSION_SECRET not configured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    const minted = await mintMcpToken(
      session.sub,
      session.org,
      session.team,
      env.PRIZLO_SESSION_SECRET,
    );
    return new Response(JSON.stringify(minted), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  return null;
}
