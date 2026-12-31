import {
  extractPathParams,
  inferModuleFromPath,
  makeSummary,
  normalizeEndpointPath,
} from '../hash.js';
import type { HttpMethod, PrizloEndpoint, PrizloOverridesFile, VirtualFileMap } from '../types.js';

const INLINE_OVERRIDE_RE =
  /(?:\/\/|#)\s*@prizlo\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)([^\r\n]*)/gi;

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of raw.matchAll(/([A-Za-z][A-Za-z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/g)) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

export function applyInlineAndFileOverrides(
  endpoints: PrizloEndpoint[],
  files: VirtualFileMap,
): PrizloEndpoint[] {
  const byId = new Map<string, PrizloEndpoint>();
  for (const ep of endpoints) byId.set(ep.id, { ...ep });

  for (const [filePath, content] of Object.entries(files)) {
    for (const match of content.matchAll(INLINE_OVERRIDE_RE)) {
      const method = match[1].toUpperCase() as HttpMethod;
      const path = normalizeEndpointPath(match[2]);
      const attrs = parseAttrs(match[3] || '');
      const id = `${method}:${path}`;

      const existing = byId.get(id);
      if (existing) {
        if (attrs.summary) existing.summary = attrs.summary;
        if (attrs.module) existing.module = attrs.module;
        if (attrs.auth !== undefined) existing.requiresAuth = attrs.auth === 'true';
        if (attrs.allowMcpMutation !== undefined) {
          existing.allowMcpMutation = attrs.allowMcpMutation === 'true';
        }
      } else {
        byId.set(id, {
          id,
          module: attrs.module || inferModuleFromPath(path),
          summary: attrs.summary || makeSummary(method, path),
          method,
          path,
          requiresAuth: attrs.auth !== 'false',
          allowMcpMutation: attrs.allowMcpMutation === 'true',
          sourceFile: filePath,
          params: extractPathParams(path).map((name) => ({
            name,
            location: 'path',
            required: true,
            type: 'string',
          })),
        });
      }
    }
  }

  const overridesRaw = files['.prizlo.overrides.json'];
  if (overridesRaw) {
    try {
      const parsed = JSON.parse(overridesRaw) as PrizloOverridesFile;
      for (const [id, entry] of Object.entries(parsed)) {
        if (entry.ignore) {
          byId.delete(id);
          continue;
        }
        const existing = byId.get(id);
        if (!existing) continue;
        if (entry.summary) existing.summary = entry.summary;
        if (entry.module) existing.module = entry.module;
        if (typeof entry.requiresAuth === 'boolean') existing.requiresAuth = entry.requiresAuth;
        if (typeof entry.allowMcpMutation === 'boolean') {
          existing.allowMcpMutation = entry.allowMcpMutation;
        }
      }
    } catch {
      // Ignore invalid overrides JSON gracefully in browser sandbox.
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const modCmp = a.module.localeCompare(b.module);
    if (modCmp !== 0) return modCmp;
    const pathCmp = a.path.localeCompare(b.path);
    if (pathCmp !== 0) return pathCmp;
    return a.method.localeCompare(b.method);
  });
}
