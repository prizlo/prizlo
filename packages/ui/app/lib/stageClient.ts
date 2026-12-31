import type { PrizloEndpoint, PrizloManifest } from '@prizlo/core';

export type ActorRole = 'admin' | 'member' | 'anon';

export interface CustomHeaderRow {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export interface StageExecutionResult {
  status: number;
  statusText: string;
  elapsedMs: number;
  bytes: number;
  text: string;
  prettyText: string;
  isJson: boolean;
  headers: Array<[string, string]>;
  url: string;
}

export interface RbacRowResult {
  actor: ActorRole;
  label: string;
  status: string;
  expected: string;
  verdict: 'PASS' | 'FAIL' | 'SKIPPED' | 'OK' | 'BLOCKED' | 'ERROR';
  notes: string;
}

const TOKEN_KEYS: Record<Exclude<ActorRole, 'anon'>, string> = {
  admin: 'prizlo.stageToken.admin',
  member: 'prizlo.stageToken.member',
};

export function getActorToken(actor: ActorRole): string {
  if (actor === 'anon') return '';
  try {
    return window.sessionStorage.getItem(TOKEN_KEYS[actor]) ?? '';
  } catch {
    return '';
  }
}

export function setActorTokens(admin: string, member: string): void {
  try {
    const a = admin.trim();
    const m = member.trim();
    if (a) window.sessionStorage.setItem(TOKEN_KEYS.admin, a);
    else window.sessionStorage.removeItem(TOKEN_KEYS.admin);
    if (m) window.sessionStorage.setItem(TOKEN_KEYS.member, m);
    else window.sessionStorage.removeItem(TOKEN_KEYS.member);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function resolveStageUrl(
  manifest: PrizloManifest,
  ep: PrizloEndpoint,
  paramValues: Record<string, string>,
): string {
  let resolvedPath = ep.path;
  const query = new URLSearchParams();

  for (const param of ep.params ?? []) {
    const val = (paramValues[`${param.location}:${param.name}`] ?? '').trim();
    if (param.location === 'path') {
      resolvedPath = resolvedPath.replace(
        `{${param.name}}`,
        encodeURIComponent(val || `:${param.name}`),
      );
    } else if (param.location === 'query' && val) {
      query.set(param.name, val);
    }
  }

  const base = (manifest.stageBasePath || '/stage').replace(/\/$/, '');
  const qs = query.toString();
  return `${base}${resolvedPath}${qs ? `?${qs}` : ''}`;
}

export function buildRedactedCurl(
  origin: string,
  stageUrl: string,
  ep: PrizloEndpoint,
  bodyText: string,
  customHeaders: CustomHeaderRow[],
): string {
  const parts = [
    `curl -X ${ep.method}`,
    JSON.stringify(`${origin}${stageUrl}`),
    "-H 'Accept: application/json'",
  ];
  if (ep.requiresAuth) {
    parts.push("-H 'Authorization: Bearer <STAGE_TOKEN>'");
  }
  for (const row of customHeaders) {
    if (row.enabled && row.key.trim()) {
      parts.push(`-H '${row.key.trim()}: ${row.value.trim().replaceAll("'", "'\\''")}'`);
    }
  }
  const body = bodyText.trim();
  if (ep.method !== 'GET' && ep.method !== 'HEAD' && body) {
    parts.push("-H 'Content-Type: application/json'");
    parts.push(`-d '${body.replaceAll("'", "'\\''")}'`);
  }
  return parts.join(' \\\n  ');
}

export async function executeStageRequest(params: {
  manifest: PrizloManifest;
  ep: PrizloEndpoint;
  actor: ActorRole;
  paramValues: Record<string, string>;
  bodyText: string;
  customHeaders: CustomHeaderRow[];
}): Promise<StageExecutionResult> {
  const url = resolveStageUrl(params.manifest, params.ep, params.paramValues);
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getActorToken(params.actor);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  for (const row of params.customHeaders) {
    if (row.enabled && row.key.trim()) {
      headers[row.key.trim()] = row.value.trim();
    }
  }

  const init: RequestInit = { method: params.ep.method, headers };
  if (params.ep.method !== 'GET' && params.ep.method !== 'HEAD') {
    const trimmed = params.bodyText.trim();
    if (trimmed) {
      headers['Content-Type'] = 'application/json';
      init.body = trimmed;
    }
  }

  const started = performance.now();
  const res = await fetch(url, init);
  const elapsedMs = Math.max(1, Math.round(performance.now() - started));
  const text = await res.text();
  const bytes = new Blob([text]).size;

  let prettyText = text;
  let isJson = false;
  try {
    prettyText = JSON.stringify(JSON.parse(text), null, 2);
    isJson = true;
  } catch {
    // Non-JSON payload stays raw.
  }

  const resHeaders: Array<[string, string]> = [];
  res.headers.forEach((v, k) => resHeaders.push([k, v]));

  return {
    status: res.status,
    statusText: res.statusText,
    elapsedMs,
    bytes,
    text,
    prettyText,
    isJson,
    headers: resHeaders,
    url,
  };
}

export async function runRbacMatrix(params: {
  manifest: PrizloManifest;
  ep: PrizloEndpoint;
  paramValues: Record<string, string>;
  bodyText: string;
  customHeaders: CustomHeaderRow[];
}): Promise<RbacRowResult[]> {
  const actors: Array<{ actor: ActorRole; label: string }> = [
    { actor: 'anon', label: 'Unauthenticated' },
    { actor: 'member', label: 'Member' },
    { actor: 'admin', label: 'Admin' },
  ];

  const rows: RbacRowResult[] = [];
  for (const item of actors) {
    if (item.actor !== 'anon' && !getActorToken(item.actor)) {
      rows.push({
        actor: item.actor,
        label: item.label,
        status: '-',
        expected: item.actor === 'admin' ? '2xx' : '2xx / 403',
        verdict: 'SKIPPED',
        notes: 'Add token in Actor Tokens to run',
      });
      continue;
    }
    try {
      const res = await executeStageRequest({ ...params, actor: item.actor });
      if (item.actor === 'anon' && params.ep.requiresAuth) {
        const pass = res.status === 401 || res.status === 403;
        rows.push({
          actor: item.actor,
          label: item.label,
          status: String(res.status),
          expected: '401 / 403',
          verdict: pass ? 'PASS' : 'FAIL',
          notes: pass
            ? `Blocked in ${res.elapsedMs} ms`
            : 'Auth bypass detected on protected route',
        });
      } else if (res.status >= 500) {
        rows.push({
          actor: item.actor,
          label: item.label,
          status: String(res.status),
          expected: '2xx / 4xx',
          verdict: 'FAIL',
          notes: `Server error (${res.elapsedMs} ms)`,
        });
      } else if (res.status >= 200 && res.status < 300) {
        rows.push({
          actor: item.actor,
          label: item.label,
          status: String(res.status),
          expected: '2xx',
          verdict: 'PASS',
          notes: `Authorized (${res.elapsedMs} ms · ${res.bytes} B)`,
        });
      } else {
        rows.push({
          actor: item.actor,
          label: item.label,
          status: String(res.status),
          expected: item.actor === 'member' ? '403 or 2xx' : '2xx',
          verdict: res.status === 403 ? 'BLOCKED' : 'FAIL',
          notes: `HTTP ${res.status} (${res.elapsedMs} ms)`,
        });
      }
    } catch (err) {
      rows.push({
        actor: item.actor,
        label: item.label,
        status: 'ERR',
        expected: '-',
        verdict: 'ERROR',
        notes: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return rows;
}
