export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeEndpointPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const collapsed = withSlash.replace(/\/+/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
}

export function extractPathParams(normalizedPath: string): string[] {
  const names: string[] = [];
  for (const match of normalizedPath.matchAll(/\{([^}]+)\}/g)) {
    const name = match[1].trim();
    if (name && !names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

export function inferModuleFromPath(normalizedPath: string): string {
  const parts = normalizedPath
    .split('/')
    .filter(Boolean)
    .filter((p) => !/^v\d+$/i.test(p) && p.toLowerCase() !== 'api' && !p.startsWith('{'));
  return parts[0] || 'root';
}

export function makeSummary(method: string, normalizedPath: string): string {
  return `${method.toUpperCase()} ${normalizedPath}`;
}
