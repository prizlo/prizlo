import type { ReactNode } from 'react';

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[{}\[\],:])/g;

export function highlightJsonLine(line: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = JSON_TOKEN_REGEX.exec(line);
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    let cls = 'tok-punc';
    if (token.startsWith('"')) {
      cls = token.endsWith(':') ? 'tok-key' : 'tok-str';
    } else if (token === 'true' || token === 'false') {
      cls = 'tok-bool';
    } else if (token === 'null') {
      cls = 'tok-null';
    } else if (/^-?\d/.test(token)) {
      cls = 'tok-num';
    }

    if (cls === 'tok-key' && token.endsWith(':')) {
      const keyPart = token.slice(0, -1);
      nodes.push(
        <span key={keyIdx++} className="tok-key">
          {keyPart}
        </span>,
        <span key={keyIdx++} className="tok-punc">
          :
        </span>,
      );
    } else {
      nodes.push(
        <span key={keyIdx++} className={cls}>
          {token}
        </span>,
      );
    }

    lastIndex = match.index + token.length;
    match = JSON_TOKEN_REGEX.exec(line);
  }
  JSON_TOKEN_REGEX.lastIndex = 0;

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : [' '];
}

export function validateJson(raw: string): { valid: boolean; error?: string; formatted?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, formatted: '' };
  try {
    const parsed = JSON.parse(trimmed);
    return { valid: true, formatted: JSON.stringify(parsed, null, 2) };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
}

export function generateTsInterface(
  endpointId: string,
  bodySchema?: Record<string, unknown>,
): string {
  const safeName = endpointId
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');

  const props = bodySchema?.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props || Object.keys(props).length === 0) {
    return `export interface ${safeName}Request {}\n`;
  }
  const reqSet = new Set(
    Array.isArray(bodySchema?.required) ? (bodySchema.required as string[]) : [],
  );
  const lines = [`export interface ${safeName}Request {`];
  for (const [name, spec] of Object.entries(props)) {
    const opt = reqSet.has(name) ? '' : '?';
    let tsType = 'unknown';
    if (Array.isArray(spec.enum) && spec.enum.length > 0) {
      tsType = spec.enum.map((v) => JSON.stringify(v)).join(' | ');
    } else if (spec.type === 'string') {
      tsType = 'string';
    } else if (spec.type === 'number' || spec.type === 'integer') {
      tsType = 'number';
    } else if (spec.type === 'boolean') {
      tsType = 'boolean';
    } else if (spec.type === 'array') {
      tsType = 'unknown[]';
    } else if (spec.type === 'object') {
      tsType = 'Record<string, unknown>';
    }
    lines.push(`  ${name}${opt}: ${tsType};`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
}
