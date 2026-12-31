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
  walkAst,
} from '../parsers/babelAst.js';
import type {
  HttpMethod,
  PrizloEndpoint,
  PrizloParam,
  PrizloScanner,
  VirtualFileMap,
} from '../types.js';

const NEXT_ROUTE_RE = /(?:^|\/)(?:src\/)?app\/(api\/.+)\/route\.(?:ts|tsx|js|jsx)$/i;
const NEXT_METHODS = new Set<HttpMethod>([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);
const AUTH_HINT_RE =
  /\b(auth|getServerSession|getSession|verifyToken|requireAuth|currentUser|getUser)\s*\(/;

function nextFileToEndpointPath(filePath: string): string | null {
  const match = filePath.match(NEXT_ROUTE_RE);
  if (!match) return null;
  const converted = match[1]
    .replace(/\[\.\.\.([^\]]+)\]/g, '{$1}')
    .replace(/\[\[\.\.\.([^\]]+)\]\]/g, '{$1}')
    .replace(/\[([^\]]+)\]/g, '{$1}');
  return normalizeEndpointPath(`/${converted}`);
}

function findSchemaInFn(
  fnNode: AstNode,
  localSchemas: Map<string, ParsedSchemaResult>,
): ParsedSchemaResult | null {
  let result: ParsedSchemaResult | null = null;
  walkAst(fnNode, (n) => {
    if (result) return;
    if (n.type === 'CallExpression') {
      const callee = n.callee as AstNode | undefined;
      if (callee?.type === 'MemberExpression') {
        const prop = callee.property as AstNode | undefined;
        const propName = prop?.type === 'Identifier' ? String(prop.name) : '';
        if (propName === 'parse' || propName === 'safeParse') {
          const obj = callee.object as AstNode | undefined;
          if (obj?.type === 'Identifier') {
            const matched = localSchemas.get(String(obj.name));
            if (matched) result = matched;
          } else if (obj?.type === 'CallExpression') {
            result = extractSchemaFromExpression(obj);
          }
        }
      }
    }
  });
  return result;
}

export const nextjsScanner: PrizloScanner = {
  id: 'nextjs',

  detect(files: VirtualFileMap): boolean {
    return Object.keys(files).some((filePath) => NEXT_ROUTE_RE.test(filePath));
  },

  scan(files: VirtualFileMap): PrizloEndpoint[] {
    const endpoints: PrizloEndpoint[] = [];

    for (const [filePath, content] of Object.entries(files)) {
      const normalizedPath = nextFileToEndpointPath(filePath);
      if (!normalizedPath) continue;

      const ast = parseJsTs(content);
      if (!ast) continue;

      const localSchemas = collectNamedSchemas(content);
      const fileRequiresAuth = AUTH_HINT_RE.test(content);

      const body = Array.isArray(ast.program && (ast.program as AstNode).body)
        ? ((ast.program as AstNode).body as AstNode[])
        : [];

      for (const stmt of body) {
        if (stmt.type !== 'ExportNamedDeclaration') continue;
        const decl = stmt.declaration as AstNode | undefined;
        if (!decl) continue;

        const candidates: Array<{ name: string; node: AstNode }> = [];
        if (
          decl.type === 'FunctionDeclaration' &&
          (decl.id as AstNode | undefined)?.type === 'Identifier'
        ) {
          candidates.push({ name: String((decl.id as AstNode).name), node: decl });
        } else if (decl.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
          for (const d of decl.declarations as AstNode[]) {
            const id = d.id as AstNode | undefined;
            const init = d.init as AstNode | undefined;
            if (id?.type === 'Identifier' && init) {
              candidates.push({ name: String(id.name), node: init });
            }
          }
        }

        for (const cand of candidates) {
          const upper = cand.name.toUpperCase() as HttpMethod;
          if (!NEXT_METHODS.has(upper)) continue;

          const params: PrizloParam[] = extractPathParams(normalizedPath).map((name) => ({
            name,
            location: 'path',
            required: true,
            type: 'string',
            example: name.toLowerCase().includes('id')
              ? '00000000-0000-4000-8000-000000000000'
              : `sample-${name}`,
          }));

          const bodySchema =
            upper === 'GET' || upper === 'HEAD' || upper === 'DELETE'
              ? null
              : findSchemaInFn(cand.node, localSchemas);

          endpoints.push({
            id: `${upper}:${normalizedPath}`,
            module: inferModuleFromPath(normalizedPath),
            summary: makeSummary(upper, normalizedPath),
            method: upper,
            path: normalizedPath,
            requiresAuth: fileRequiresAuth,
            allowMcpMutation: false,
            sourceFile: filePath,
            params,
            ...(bodySchema
              ? {
                  bodySchema: bodySchema.schema,
                  bodyExample: bodySchema.example,
                }
              : {}),
          });
        }
      }
    }

    return endpoints;
  },
};
