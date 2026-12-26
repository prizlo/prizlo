import { parse } from '@babel/parser';

export interface AstNode {
  type: string;
  [key: string]: unknown;
}

export interface ParsedSchemaResult {
  schema: Record<string, unknown>;
  example: Record<string, unknown>;
  xorGroups?: string[][];
}

export function parseJsTs(code: string): AstNode | null {
  try {
    return parse(code, {
      sourceType: 'unambiguous',
      allowReturnOutsideFunction: true,
      errorRecovery: true,
      plugins: ['typescript', 'jsx', 'decorators-legacy'],
    }) as unknown as AstNode;
  } catch {
    return null;
  }
}

export function walkAst(node: unknown, visit: (n: AstNode) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit);
    return;
  }
  const astNode = node as AstNode;
  if (typeof astNode.type === 'string') {
    visit(astNode);
  }
  for (const key of Object.keys(astNode)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue;
    const child = astNode[key];
    if (child && typeof child === 'object') {
      walkAst(child, visit);
    }
  }
}

export function readStringLiteral(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  const n = node as AstNode;
  if (n.type === 'StringLiteral' && typeof n.value === 'string') {
    return n.value;
  }
  if (
    n.type === 'TemplateLiteral' &&
    Array.isArray(n.expressions) &&
    n.expressions.length === 0 &&
    Array.isArray(n.quasis) &&
    n.quasis.length === 1
  ) {
    const quasi = n.quasis[0] as AstNode;
    const value = quasi.value as { cooked?: string } | undefined;
    return typeof value?.cooked === 'string' ? value.cooked : null;
  }
  return null;
}

export function readNumberLiteral(node: unknown): number | null {
  if (!node || typeof node !== 'object') return null;
  const n = node as AstNode;
  if (n.type === 'NumericLiteral' && typeof n.value === 'number') {
    return n.value;
  }
  if (
    n.type === 'UnaryExpression' &&
    n.operator === '-' &&
    (n.argument as AstNode | undefined)?.type === 'NumericLiteral'
  ) {
    return -((n.argument as AstNode).value as number);
  }
  return null;
}

export function readPropertyKey(prop: AstNode): string | null {
  const key = prop.key as AstNode | undefined;
  if (!key) return null;
  if (key.type === 'Identifier' && typeof key.name === 'string') return key.name;
  return readStringLiteral(key);
}

interface CallStep {
  name: string;
  args: unknown[];
}

function unwrapCallChain(node: AstNode): { root: string | null; steps: CallStep[] } {
  const steps: CallStep[] = [];
  let current: unknown = node;

  while (current && typeof current === 'object') {
    const n = current as AstNode;
    if (n.type === 'CallExpression') {
      const callee = n.callee as AstNode | undefined;
      if (callee?.type === 'MemberExpression') {
        const prop = callee.property as AstNode | undefined;
        const name = prop?.type === 'Identifier' ? String(prop.name) : null;
        if (name) {
          steps.unshift({ name, args: Array.isArray(n.arguments) ? n.arguments : [] });
        }
        current = callee.object;
        continue;
      }
      if (callee?.type === 'Identifier') {
        return { root: String(callee.name), steps };
      }
      break;
    }
    if (n.type === 'Identifier') {
      return { root: String(n.name), steps };
    }
    break;
  }
  return { root: null, steps };
}

function buildFieldSample(fieldName: string, schema: Record<string, unknown>): unknown {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  const type = schema.type;
  if (type === 'boolean') return true;
  if (type === 'integer' || type === 'number') {
    if (typeof schema.minimum === 'number') return schema.minimum;
    return type === 'integer' ? 1 : 0.5;
  }
  if (type === 'array') {
    const items = schema.items as Record<string, unknown> | undefined;
    return items ? [buildFieldSample(fieldName, items)] : [];
  }
  if (type === 'object') {
    const props = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      out[k] = buildFieldSample(k, v);
    }
    return out;
  }
  if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000000';
  if (schema.format === 'email') return 'user@example.com';
  if (schema.format === 'uri') return 'https://example.com';
  if (schema.format === 'date-time') return '2026-01-01T00:00:00Z';

  let sample = fieldName === 'name' ? 'Example Name' : `example-${fieldName || 'value'}`;
  if (typeof schema.minLength === 'number' && sample.length < schema.minLength) {
    sample = sample.padEnd(schema.minLength, 'x');
  }
  if (typeof schema.maxLength === 'number' && sample.length > schema.maxLength) {
    sample = sample.slice(0, schema.maxLength);
  }
  return sample;
}

function parseFieldChain(
  node: AstNode,
  kind: 'zod' | 'joi',
): { schema: Record<string, unknown>; required: boolean } {
  const { root, steps } = unwrapCallChain(node);
  const schema: Record<string, unknown> = { type: 'string' };
  let required = kind === 'zod';

  if (root === 'z' || root === 'zod' || root === 'Joi' || root === 'joi') {
    for (const step of steps) {
      if (step.name === 'string') schema.type = 'string';
      else if (step.name === 'number') schema.type = 'number';
      else if (step.name === 'int' || step.name === 'integer') schema.type = 'integer';
      else if (step.name === 'boolean' || step.name === 'bool') schema.type = 'boolean';
      else if (step.name === 'uuid' || step.name === 'guid') schema.format = 'uuid';
      else if (step.name === 'email') schema.format = 'email';
      else if (step.name === 'url' || step.name === 'uri') schema.format = 'uri';
      else if (step.name === 'datetime') schema.format = 'date-time';
      else if (step.name === 'positive') {
        schema.minimum = 1;
      } else if (step.name === 'min') {
        const limit = readNumberLiteral(step.args[0]);
        if (limit !== null) {
          if (schema.type === 'string') schema.minLength = limit;
          else if (schema.type === 'array') schema.minItems = limit;
          else schema.minimum = limit;
        }
      } else if (step.name === 'max') {
        const limit = readNumberLiteral(step.args[0]);
        if (limit !== null) {
          if (schema.type === 'string') schema.maxLength = limit;
          else if (schema.type === 'array') schema.maxItems = limit;
          else schema.maximum = limit;
        }
      } else if (step.name === 'enum' && step.args[0]) {
        const arr = step.args[0] as AstNode;
        if (arr.type === 'ArrayExpression' && Array.isArray(arr.elements)) {
          const vals = arr.elements.map(readStringLiteral).filter((v): v is string => v !== null);
          if (vals.length > 0) schema.enum = vals;
        }
      } else if (step.name === 'valid') {
        const vals = step.args.map(readStringLiteral).filter((v): v is string => v !== null);
        if (vals.length > 0) schema.enum = vals;
      } else if (step.name === 'array') {
        schema.type = 'array';
        if (step.args[0] && typeof step.args[0] === 'object') {
          schema.items = parseFieldChain(step.args[0] as AstNode, kind).schema;
        } else {
          schema.items = { type: 'string' };
        }
      } else if (step.name === 'items' && step.args[0] && typeof step.args[0] === 'object') {
        schema.type = 'array';
        schema.items = parseFieldChain(step.args[0] as AstNode, kind).schema;
      } else if (step.name === 'object' && step.args[0] && typeof step.args[0] === 'object') {
        schema.type = 'object';
        const nested = extractObjectProperties(step.args[0] as AstNode, kind);
        schema.properties = nested.properties;
        if (nested.required.length > 0) schema.required = nested.required;
      } else if (step.name === 'optional') {
        required = false;
      } else if (step.name === 'required') {
        required = true;
      } else if (step.name === 'nullable') {
        schema.nullable = true;
      }
    }
  }

  return { schema, required };
}

function extractObjectProperties(
  objNode: AstNode,
  kind: 'zod' | 'joi',
): {
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  example: Record<string, unknown>;
} {
  const properties: Record<string, Record<string, unknown>> = {};
  const required: string[] = [];
  const example: Record<string, unknown> = {};

  if (objNode.type !== 'ObjectExpression' || !Array.isArray(objNode.properties)) {
    return { properties, required, example };
  }

  for (const rawProp of objNode.properties) {
    const prop = rawProp as AstNode;
    if (prop.type !== 'ObjectProperty') continue;
    const key = readPropertyKey(prop);
    const val = prop.value as AstNode | undefined;
    if (!key || !val) continue;

    const parsed = parseFieldChain(val, kind);
    properties[key] = parsed.schema;
    if (parsed.required) required.push(key);
    example[key] = buildFieldSample(key, parsed.schema);
  }

  return { properties, required, example };
}

export function extractSchemaFromExpression(
  node: AstNode,
  kind?: 'zod' | 'joi',
): ParsedSchemaResult | null {
  const { root, steps } = unwrapCallChain(node);
  const detectedKind: 'zod' | 'joi' | null =
    kind ??
    (root === 'z' || root === 'zod' ? 'zod' : root === 'Joi' || root === 'joi' ? 'joi' : null);
  if (!detectedKind) return null;

  const objectStep = steps.find((s) => s.name === 'object');
  if (!objectStep || !objectStep.args[0]) return null;

  const obj = objectStep.args[0] as AstNode;
  const { properties, required, example } = extractObjectProperties(obj, detectedKind);

  const xorGroups: string[][] = [];
  for (const step of steps) {
    if (step.name === 'xor') {
      const peers = step.args.map(readStringLiteral).filter((v): v is string => v !== null);
      if (peers.length > 1) {
        xorGroups.push(peers);
        for (const secondary of peers.slice(1)) {
          delete example[secondary];
        }
      }
    }
  }

  const schema: Record<string, unknown> = {
    type: 'object',
    properties,
    additionalProperties: false,
  };
  if (required.length > 0) schema.required = required;

  return {
    schema,
    example,
    ...(xorGroups.length > 0 ? { xorGroups } : {}),
  };
}

export function collectNamedSchemas(code: string): Map<string, ParsedSchemaResult> {
  const ast = parseJsTs(code);
  const map = new Map<string, ParsedSchemaResult>();
  if (!ast) return map;

  walkAst(ast, (node) => {
    if (
      node.type === 'VariableDeclarator' &&
      (node.id as AstNode | undefined)?.type === 'Identifier' &&
      node.init &&
      typeof node.init === 'object'
    ) {
      const name = String((node.id as AstNode).name);
      const parsed = extractSchemaFromExpression(node.init as AstNode);
      if (parsed) {
        map.set(name, parsed);
      }
    }
  });

  return map;
}
