import type { PrizloEndpoint, PrizloManifest } from '@prizlo/core';

function summarizeBodySchema(schema: Record<string, unknown> | undefined): string {
  if (!schema || typeof schema.properties !== 'object' || schema.properties === null) {
    return '';
  }
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  const props = schema.properties as Record<string, Record<string, unknown>>;
  const fields = Object.entries(props).map(([name, field]) => {
    const type = Array.isArray(field.enum)
      ? `enum(${field.enum.join('|')})`
      : String(field.format ?? field.type ?? 'any');
    const bounds =
      typeof field.minLength === 'number' || typeof field.maxLength === 'number'
        ? `(${field.minLength ?? 0}..${field.maxLength ?? ''})`
        : typeof field.minimum === 'number' || typeof field.maximum === 'number'
          ? `(${field.minimum ?? ''}..${field.maximum ?? ''})`
          : '';
    return `${name}: ${type}${bounds}${required.has(name) ? '*' : ''}`;
  });
  return fields.length > 0 ? `body: { ${fields.join(', ')} }` : '';
}

export function generateLlmsApiTxt(manifest: PrizloManifest): string {
  const lines: string[] = [
    `# Prizlo API Contract (sha256: ${manifest.manifestSha256.slice(0, 12)})`,
    `# Framework: ${manifest.framework} | Endpoints: ${manifest.endpoints.length} | Stage: ${manifest.stageBasePath} | MCP: /mcp`,
    '',
  ];

  const byModule = new Map<string, PrizloEndpoint[]>();
  for (const ep of manifest.endpoints) {
    const list = byModule.get(ep.module) || [];
    list.push(ep);
    byModule.set(ep.module, list);
  }

  for (const [mod, list] of byModule.entries()) {
    lines.push(`## ${mod}`);
    for (const ep of list) {
      const tags = [
        ep.requiresAuth ? 'auth' : 'public',
        ...(ep.allowMcpMutation ? ['mcp-write'] : []),
      ];
      const parts: string[] = [];
      if (ep.params.length > 0) {
        parts.push(
          `params: ${ep.params
            .map((p) => `${p.location}.${p.name}(${p.format ?? p.type}${p.required ? '*' : ''})`)
            .join(', ')}`,
        );
      }
      const bodyText = summarizeBodySchema(ep.bodySchema);
      if (bodyText) parts.push(bodyText);
      const suffix = parts.length > 0 ? ` -> ${parts.join(' | ')}` : '';
      lines.push(`- ${ep.method} ${ep.path} [${tags.join(',')}]${suffix}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}
