import { signHmacJwt, verifyHmacJwt } from './crypto.js';

export interface PrizloEnv {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  STAGE_API_ORIGIN: string;
  GITHUB_ORG?: string;
  GITHUB_TEAM?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  PRIZLO_SESSION_SECRET?: string;
  MCP_ALLOW_MUTATIONS?: string;
  DISABLE_AUTH?: string;
}

export interface PrizloSessionPayload extends Record<string, unknown> {
  sub: string;
  org: string;
  team: string;
  aud: 'prizlo-session';
  exp: number;
}

const SESSION_COOKIE = 'prizlo_session';
const SESSION_TTL_SEC = 60 * 60 * 24;

export function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return null;
}

export async function getActiveSession(
  request: Request,
  env: PrizloEnv,
): Promise<PrizloSessionPayload | null> {
  if (env.DISABLE_AUTH === 'true') {
    return {
      sub: 'local-dev',
      org: env.GITHUB_ORG || 'local',
      team: env.GITHUB_TEAM || 'local',
      aud: 'prizlo-session',
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
    };
  }
  if (!env.PRIZLO_SESSION_SECRET) return null;
  const raw = parseCookieValue(request.headers.get('cookie'), SESSION_COOKIE);
  if (!raw) return null;
  return verifyHmacJwt<PrizloSessionPayload>(raw, env.PRIZLO_SESSION_SECRET, 'prizlo-session');
}

export async function handleGitHubAuthRoutes(
  request: Request,
  env: PrizloEnv,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname === '/auth/login') {
    if (!env.GITHUB_CLIENT_ID) {
      return new Response('GITHUB_CLIENT_ID is not configured', { status: 500 });
    }
    const redirectUri = `${url.origin}/auth/callback`;
    const ghUrl = new URL('https://github.com/login/oauth/authorize');
    ghUrl.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
    ghUrl.searchParams.set('redirect_uri', redirectUri);
    ghUrl.searchParams.set('scope', 'read:org');
    return Response.redirect(ghUrl.toString(), 302);
  }

  if (url.pathname === '/auth/callback') {
    const code = url.searchParams.get('code');
    if (
      !code ||
      !env.GITHUB_CLIENT_ID ||
      !env.GITHUB_CLIENT_SECRET ||
      !env.GITHUB_ORG ||
      !env.GITHUB_TEAM ||
      !env.PRIZLO_SESSION_SECRET
    ) {
      return new Response('Missing GitHub OAuth configuration or authorization code', {
        status: 400,
      });
    }

    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return new Response('GitHub OAuth token exchange failed', { status: 401 });
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'prizlo-worker',
      },
    });
    if (!userRes.ok) {
      return new Response('Failed to verify GitHub identity', { status: 401 });
    }
    const ghUser = (await userRes.json()) as { login?: string };
    if (!ghUser.login) {
      return new Response('Missing GitHub login', { status: 401 });
    }

    const membershipRes = await fetch(
      `https://api.github.com/orgs/${encodeURIComponent(env.GITHUB_ORG)}/teams/${encodeURIComponent(env.GITHUB_TEAM)}/memberships/${encodeURIComponent(ghUser.login)}`,
      {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'prizlo-worker',
        },
      },
    );

    if (!membershipRes.ok) {
      return new Response(
        `Access denied: @${ghUser.login} is not an active member of ${env.GITHUB_ORG}/${env.GITHUB_TEAM}.`,
        { status: 403 },
      );
    }

    const membership = (await membershipRes.json()) as { state?: string };
    if (membership.state !== 'active') {
      return new Response(
        `Access denied: @${ghUser.login} membership in ${env.GITHUB_ORG}/${env.GITHUB_TEAM} is not active.`,
        { status: 403 },
      );
    }

    const sessionToken = await signHmacJwt(
      {
        sub: ghUser.login,
        org: env.GITHUB_ORG,
        team: env.GITHUB_TEAM,
        aud: 'prizlo-session',
        exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
      },
      env.PRIZLO_SESSION_SECRET,
    );

    return new Response(null, {
      status: 302,
      headers: {
        Location: '/',
        'Set-Cookie': `${SESSION_COOKIE}=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}`,
      },
    });
  }

  return null;
}
