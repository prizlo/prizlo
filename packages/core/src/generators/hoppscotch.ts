import type { PrizloEndpoint, PrizloManifest } from '../types.js';

export interface HoppscotchBundle {
  collection: Record<string, unknown>;
  environments: Array<Record<string, unknown>>;
}

function toHoppscotchPath(path: string): string {
  return path.replace(/\{([^}]+)\}/g, '<<$1>>');
}

function formatFolderName(moduleName: string): string {
  return moduleName
    .replace(/[-_]/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}

function endpointToRequest(ep: PrizloEndpoint): Record<string, unknown> {
  const hasBody = ep.bodyExample !== undefined;
  const queryParams = ep.params
    .filter((p) => p.location === 'query')
    .map((p) => ({
      key: p.name,
      value: p.example !== undefined ? String(p.example) : '',
      active: p.required,
      description: '',
    }));

  const pathVars = ep.params
    .filter((p) => p.location === 'path')
    .map((p) => ({
      key: p.name,
      value: p.example !== undefined ? String(p.example) : '00000000-0000-4000-8000-000000000000',
      active: false,
    }));

  const testLines: string[] = [];
  if (ep.xorBodyGroups && ep.xorBodyGroups.length > 0) {
    testLines.push(
      `// Mutually exclusive body fields: ${ep.xorBodyGroups.map((g) => g.join(' XOR ')).join('; ')}`,
    );
  }
  testLines.push(
    'pw.test("Status is 2xx", () => {',
    '  pw.expect(pw.response.status >= 200 && pw.response.status < 300).toBe(true);',
    '});',
  );

  return {
    v: '11',
    name: `${ep.summary} (${ep.method})`,
    method: ep.method,
    endpoint: `<<baseUrl>>${toHoppscotchPath(ep.path)}`,
    params: queryParams,
    headers: hasBody
      ? [{ key: 'Content-Type', value: 'application/json', active: true, description: '' }]
      : [],
    preRequestScript: '',
    testScript: testLines.join('\n'),
    auth: ep.requiresAuth
      ? { authType: 'inherit', authActive: true }
      : { authType: 'none', authActive: true },
    body: hasBody
      ? { contentType: 'application/json', body: JSON.stringify(ep.bodyExample, null, 2) }
      : { contentType: null, body: null },
    requestVariables: pathVars,
    responses: {},
  };
}

function makeEnv(id: string, name: string, baseUrl: string): Record<string, unknown> {
  const mk = (key: string, value: string, secret = false) => ({
    key,
    initialValue: secret ? '' : value,
    currentValue: secret ? '' : value,
    secret,
  });
  return {
    v: 2,
    id,
    name,
    variables: [
      mk('baseUrl', baseUrl, false),
      mk('stageEmail', '', false),
      mk('stagePassword', '', true),
      mk('stageToken', '', true),
    ],
  };
}

export function toHoppscotchBundle(
  manifest: PrizloManifest,
  title = 'Prizlo API Collection',
): HoppscotchBundle {
  const byModule = new Map<string, PrizloEndpoint[]>();
  for (const ep of manifest.endpoints) {
    const list = byModule.get(ep.module) || [];
    list.push(ep);
    byModule.set(ep.module, list);
  }

  const folders = Array.from(byModule.entries()).map(([moduleName, list]) => ({
    v: 6,
    _ref_id: `coll_prizlo_${moduleName}`,
    name: formatFolderName(moduleName),
    folders: [],
    requests: list.map(endpointToRequest),
    auth: { authType: 'inherit', authActive: true },
    headers: [],
    variables: [],
  }));

  return {
    collection: {
      v: 6,
      _ref_id: 'coll_prizlo_root',
      name: title,
      folders,
      requests: [],
      auth: {
        authType: 'bearer',
        authActive: true,
        token: '<<stageToken>>',
      },
      headers: [{ key: 'Accept', value: 'application/json', active: true, description: '' }],
      variables: [],
    },
    environments: [
      makeEnv('prizlo-stage-actor-1', 'Stage - Actor 1 (Owner / Admin)', manifest.stageBasePath),
      makeEnv('prizlo-stage-actor-2', 'Stage - Actor 2 (Member)', manifest.stageBasePath),
      makeEnv('prizlo-stage-actor-3', 'Stage - Actor 3 (Secondary)', manifest.stageBasePath),
      makeEnv('prizlo-local-offline', 'Local (localhost:3000)', 'http://localhost:3000'),
    ],
  };
}
