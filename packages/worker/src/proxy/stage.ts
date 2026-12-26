import { assertSafeStageOrigin, stripPortalCookies } from '../security/guards.js';

export function buildStageProxyRequest(
  request: Request,
  stageApiOrigin: string,
  stageBasePath = '/stage',
): Request | null {
  const url = new URL(request.url);
  if (url.pathname !== stageBasePath && !url.pathname.startsWith(`${stageBasePath}/`)) {
    return null;
  }

  const safeOrigin = assertSafeStageOrigin(stageApiOrigin);
  const targetUrl = `${safeOrigin.origin}${url.pathname}${url.search}`;
  const headers = new Headers(request.headers);
  const cleanedCookie = stripPortalCookies(headers.get('cookie'));
  if (cleanedCookie) headers.set('cookie', cleanedCookie);
  else headers.delete('cookie');
  headers.delete('cf-access-jwt-assertion');
  headers.delete('cf-connecting-ip');
  headers.delete('host');

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half';
  }
  return new Request(targetUrl, init);
}
