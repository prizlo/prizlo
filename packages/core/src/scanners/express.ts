import {
  extractPathParams,
  inferModuleFromPath,
  makeSummary,
  normalizeEndpointPath,
} from '../hash.js';
import {
  type AstNode,
  type ParsedSchemaResult,
  collectNamedSchemas,
  extractSchemaFromExpression,
  parseJsTs,
  readStringLiteral,
  walkAst,
} from '../parsers/babelAst.js';
import type {
  HttpMethod,
  PrizloEndpoint,
  PrizloParam,
  PrizloScanner,
  VirtualFileMap,
} from '../types.js';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
const AUTH_HINT_RE = /auth|verifytoken|protect|session|jwt|guard|bearer|rbac|roleaccess/i;

function normalizeExpressPath(raw: string): string {
  return normalizeEndpointPath(raw.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}'));
}

function isJsTsSource(filePath: string): boolean {
  return /\.(?:ts|tsx|js|jsx|mjs|cjs)$/i.test(filePath) && !/\.d\.ts$/i.test(filePath);
}

function extractInlineOrNamedSchema(
  args: unknown[],
  localSchemas: Map<string, ParsedSchemaResult>,
): ParsedSchemaResult | null {
  for (const arg of args) {
    if (!arg || typeof arg !== 'object') continue;
    const node = arg as AstNode;
    if (node.type === 'CallExpression') {
      const direct = extractSchemaFromExpression(node);
      if (direct) return direct;
      if (Array.isArray(node.arguments)) {
        const inner = extractInlineOrNamedSchema(node.arguments, localSchemas);
        if (inner) return inner;
      }
    }
    if (node.type === 'Identifier' && typeof node.name === 'string') {
      const found = localSchemas.get(node.name);
      if (found) return found;
    }
  }
  return null;
}

function findInlineBodySchemaInHandler(
  handlerNode: AstNode,
  localSchemas: Map<string, ParsedSchemaResult>,
): ParsedSchemaResult | null {
  let found: ParsedSchemaResult | null = null;
  walkAst(handlerNode, (n) => {
    if (found) return;
    if (n.type === 'CallExpression') {
      const callee = n.callee as AstNode | undefined;
      if (callee?.type === 'MemberExpression') {
        const prop = callee.property as AstNode | undefined;
        const propName = prop?.type === 'Identifier' ? String(prop.name) : '';
        if (propName === 'parse' || propName === 'safeParse' || propName === 'validate') {
          const obj = callee.object as AstNode | undefined;
          if (obj?.type === 'Identifier') {
            const matched = localSchemas.get(String(obj.name));
            if (matched) found = matched;
          } else if (obj?.type === 'CallExpression') {
            found = extractSchemaFromExpression(obj);
          }
        }
      }
    }
  });
  return found;
}

function extractRouterPrefixes(files: VirtualFileMap): Map<string, string> {
  const prefixes = new Map<string, string>();
  for (const [filePath, content] of Object.entries(files)) {
    if (!isJsTsSource(filePath)) continue;
    const ast = parseJsTs(content);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type !== 'CallExpression') return;
      const callee = node.callee as AstNode | undefined;
      if (callee?.type !== 'MemberExpression') return;
      const prop = callee.property as AstNode | undefined;
      if (prop?.type !== 'Identifier' || prop.name !== 'use') return;
      const args = Array.isArray(node.arguments) ? node.arguments : [];
      if (args.length < 2) return;
      const prefix = readStringLiteral(args[0]);
      if (!prefix) return;
      const target = args[args.length - 1] as AstNode;
      if (target?.type === 'Identifier' && typeof target.name === 'string') {
        prefixes.set(target.name, normalizeEndpointPath(prefix));
      }
    });
  }
  return prefixes;
}

function collectGlobalSchemas(files: VirtualFileMap): Map<string, ParsedSchemaResult> {
  const all = new Map<string, ParsedSchemaResult>();
  for (const [filePath, content] of Object.entries(files)) {
    if (!isJsTsSource(filePath)) continue;
    const local = collectNamedSchemas(content);
    for (const [k, v] of local) all.set(k, v);
  }
  return all;
}

function hasAuthMiddleware(args: unknown[]): boolean {
  for (const arg of args.slice(1)) {
    if (!arg || typeof arg !== 'object') continue;
    let found = false;
    walkAst(arg, (n) => {
      if (n.type === 'Identifier' && typeof n.name === 'string' && AUTH_HINT_RE.test(n.name)) {
        found = true;
      }
    });
    if (found) return true;
  }
  return false;
}

export const expressScanner: PrizloScanner = {
  id: 'express',

  detect(files: VirtualFileMap): boolean {
    const pkgRaw = files['package.json'];
    if (pkgRaw && /"express"\s*:/.test(pkgRaw)) {
      return true;
    }
    return Object.entries(files).some(
      ([p, content]) =>
        isJsTsSource(p) && (/\bexpress\(\)/.test(content) || /\bRouter\(\)/.test(content)),
    );
  },

  scan(files: VirtualFileMap): PrizloEndpoint[] {
    const endpoints: PrizloEndpoint[] = [];
    const routerPrefixes = extractRouterPrefixes(files);
    const globalSchemas = collectGlobalSchemas(files);
    const seen = new Set<string>();

    for (const [filePath, content] of Object.entries(files)) {
      if (!isJsTsSource(filePath)) continue;
      if (/(?:^|\/)app\/api\//.test(filePath)) continue;

      const ast = parseJsTs(content);
      if (!ast) continue;

      const localSchemas = new Map(globalSchemas);
      for (const [k, v] of collectNamedSchemas(content)) {
        localSchemas.set(k, v);
      }

      walkAst(ast, (node) => {
        if (node.type !== 'CallExpression') return;
        const callee = node.callee as AstNode | undefined;
        if (callee?.type !== 'MemberExpression') return;
        const prop = callee.property as AstNode | undefined;
        const obj = callee.object as AstNode | undefined;
        if (prop?.type !== 'Identifier' || obj?.type !== 'Identifier') return;

        const methodLower = String(prop.name).toLowerCase();
        if (!HTTP_METHODS.has(methodLower)) return;

        const objName = String(obj.name);
        if (!/(app|router|server|api)/i.test(objName)) return;

        const args = Array.isArray(node.arguments) ? node.arguments : [];
        const rawRoutePath = readStringLiteral(args[0]);
        if (!rawRoutePath || !rawRoutePath.startsWith('/')) return;

        const prefix = routerPrefixes.get(objName) || '';
        const fullPath = normalizeExpressPath(prefix ? `${prefix}/${rawRoutePath}` : rawRoutePath);
        const method = methodLower.toUpperCase() as HttpMethod;
        const id = `${method}:${fullPath}`;
        if (seen.has(id)) return;
        seen.add(id);

        const params: PrizloParam[] = extractPathParams(fullPath).map((name) => ({
          name,
          location: 'path',
          required: true,
          type: 'string',
          example: name.toLowerCase().includes('id')
            ? '00000000-0000-4000-8000-000000000000'
            : `sample-${name}`,
        }));

        const handlerArgs = args.slice(1);
        let parsedSchema = extractInlineOrNamedSchema(handlerArgs, localSchemas);
        if (!parsedSchema && handlerArgs.length > 0) {
          const lastArg = handlerArgs[handlerArgs.length - 1] as AstNode;
          parsedSchema = findInlineBodySchemaInHandler(lastArg, localSchemas);
        }

        endpoints.push({
          id,
          module: inferModuleFromPath(fullPath),
          summary: makeSummary(method, fullPath),
          method,
          path: fullPath,
          requiresAuth: hasAuthMiddleware(args),
          allowMcpMutation: false,
          sourceFile: filePath,
          params,
          ...(parsedSchema
            ? {
                bodySchema: parsedSchema.schema,
                bodyExample: parsedSchema.example,
                ...(parsedSchema.xorGroups ? { xorBodyGroups: parsedSchema.xorGroups } : {}),
              }
            : {}),
        });
      });
    }

    return endpoints;
  },
};
