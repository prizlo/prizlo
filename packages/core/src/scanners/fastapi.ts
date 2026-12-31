import {
  extractPathParams,
  inferModuleFromPath,
  makeSummary,
  normalizeEndpointPath,
} from '../hash.js';
import type {
  HttpMethod,
  PrizloEndpoint,
  PrizloParam,
  PrizloScanner,
  VirtualFileMap,
} from '../types.js';

interface PydanticModel {
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  example: Record<string, unknown>;
}

const PY_TYPE_MAP: Record<string, { type: PrizloParam['type']; sample: unknown }> = {
  str: { type: 'string', sample: 'example' },
  int: { type: 'integer', sample: 1 },
  float: { type: 'number', sample: 1.5 },
  bool: { type: 'boolean', sample: true },
  UUID: { type: 'string', sample: '00000000-0000-4000-8000-000000000000' },
};

function parsePydanticModels(files: VirtualFileMap): Map<string, PydanticModel> {
  const models = new Map<string, PydanticModel>();

  for (const [filePath, content] of Object.entries(files)) {
    if (!filePath.endsWith('.py')) continue;
    const lines = content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const classMatch = lines[i].match(
        /^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*BaseModel\s*\)\s*:/,
      );
      if (!classMatch) continue;
      const modelName = classMatch[1];
      const properties: Record<string, Record<string, unknown>> = {};
      const required: string[] = [];
      const example: Record<string, unknown> = {};

      for (let j = i + 1; j < lines.length; j += 1) {
        const line = lines[j];
        if (line.trim() === '' || line.trim().startsWith('#')) continue;
        if (!/^\s+/.test(line)) break;

        const fieldMatch = line.match(
          /^\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=\n#]+)(?:=\s*(.+))?$/,
        );
        if (!fieldMatch) continue;
        const fieldName = fieldMatch[1];
        const rawType = fieldMatch[2].trim();
        const defaultExpr = fieldMatch[3]?.trim();

        const isOptional = /^Optional\[/.test(rawType) || /\|\s*None\b/.test(rawType);
        const cleanType = rawType
          .replace(/^Optional\[([^\]]+)\]$/, '$1')
          .replace(/\|\s*None\b/, '')
          .trim();

        if (/^list\[/i.test(cleanType)) {
          properties[fieldName] = { type: 'array', items: { type: 'string' } };
          example[fieldName] = ['example'];
        } else {
          const mapped = PY_TYPE_MAP[cleanType] || {
            type: 'string',
            sample: `example-${fieldName}`,
          };
          properties[fieldName] = {
            type: mapped.type,
            ...(cleanType === 'UUID' ? { format: 'uuid' } : {}),
          };
          example[fieldName] =
            fieldName === 'name' && mapped.type === 'string' ? 'Example Name' : mapped.sample;
        }

        if (!isOptional && !defaultExpr) {
          required.push(fieldName);
        }
      }

      models.set(modelName, { properties, required, example });
    }
  }

  return models;
}

export const fastapiScanner: PrizloScanner = {
  id: 'fastapi',

  detect(files: VirtualFileMap): boolean {
    return Object.entries(files).some(
      ([filePath, content]) =>
        filePath.endsWith('.py') && /\b(FastAPI|APIRouter)\s*\(/.test(content),
    );
  },

  scan(files: VirtualFileMap): PrizloEndpoint[] {
    const endpoints: PrizloEndpoint[] = [];
    const models = parsePydanticModels(files);

    for (const [filePath, content] of Object.entries(files)) {
      if (!filePath.endsWith('.py')) continue;

      const routerPrefixes = new Map<string, string>();
      for (const m of content.matchAll(
        /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*APIRouter\s*\([^)]*prefix\s*=\s*["']([^"']+)["']/g,
      )) {
        routerPrefixes.set(m[1], normalizeEndpointPath(m[2]));
      }

      const routeRe =
        /@([A-Za-z_][A-Za-z0-9_]*)\.(get|post|put|patch|delete|head|options)\s*\(\s*["']([^"']+)["'][^)]*\)\s*\r?\n\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->[\s\S]*?)?:/g;

      for (const match of content.matchAll(routeRe)) {
        const objName = match[1];
        const method = match[2].toUpperCase() as HttpMethod;
        const rawPath = match[3];
        const fnName = match[4];
        const paramsStr = match[5];

        const prefix = routerPrefixes.get(objName) || '';
        const fullPath = normalizeEndpointPath(prefix ? `${prefix}/${rawPath}` : rawPath);
        const pathParamSet = new Set(extractPathParams(fullPath));
        const params: PrizloParam[] = [];
        let bodyModel: PydanticModel | null = null;
        let requiresAuth = false;

        for (const rawArg of paramsStr.split(',')) {
          const arg = rawArg.trim();
          if (!arg) continue;
          if (/Depends\s*\(/.test(arg)) {
            if (/auth|user|token|jwt|security/i.test(arg)) requiresAuth = true;
            continue;
          }
          const argMatch = arg.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+?)(?:\s*=\s*(.+))?$/);
          if (!argMatch) continue;
          const name = argMatch[1];
          const typeName = argMatch[2].replace(/Optional\[([^\]]+)\]/, '$1').trim();
          const hasDefault = Boolean(argMatch[3]);

          const matchedModel = models.get(typeName);
          if (matchedModel) {
            bodyModel = matchedModel;
            continue;
          }

          const mapped = PY_TYPE_MAP[typeName] || {
            type: 'string' as const,
            sample: `sample-${name}`,
          };
          const isPath = pathParamSet.has(name);
          params.push({
            name,
            location: isPath ? 'path' : 'query',
            required: isPath ? true : !hasDefault,
            type: mapped.type,
            ...(typeName === 'UUID' ? { format: 'uuid' as const } : {}),
            example: mapped.sample as string | number | boolean,
          });
        }

        for (const pName of pathParamSet) {
          if (!params.some((p) => p.name === pName && p.location === 'path')) {
            params.push({ name: pName, location: 'path', required: true, type: 'string' });
          }
        }

        const prettySummary = fnName.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

        endpoints.push({
          id: `${method}:${fullPath}`,
          module: inferModuleFromPath(fullPath),
          summary: prettySummary || makeSummary(method, fullPath),
          method,
          path: fullPath,
          requiresAuth,
          allowMcpMutation: false,
          sourceFile: filePath,
          params,
          ...(bodyModel
            ? {
                bodySchema: {
                  type: 'object',
                  properties: bodyModel.properties,
                  additionalProperties: false,
                  ...(bodyModel.required.length > 0 ? { required: bodyModel.required } : {}),
                },
                bodyExample: bodyModel.example,
              }
            : {}),
        });
      }
    }

    return endpoints;
  },
};
