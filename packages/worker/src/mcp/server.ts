import type { PrizloManifest } from '@prizlo/core';
import type { PrizloEnv } from '../auth/githubTeam.js';
import { verifyMcpBearerToken } from '../auth/mcpToken.js';
import {
  assertMcpCallAllowed,
  assertSafeStageOrigin,
  frameUntrustedApiResponse,
} from '../security/guards.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const META_TOOLS = [
  {
    name: 'search_endpoints',
    description: 'Search endpoints in the pinned Prizlo API manifest by keyword or module name.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword to match path, summary, or method.' },
        module: { type: 'string', description: 'Optional module filter.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_endpoint_schema',
    description:
      'Fetch exact path/query params, validator JSON schema, auth flag, and example payload for one endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string', description: 'Endpoint id (e.g., GET:/groups/{groupId}).' },
      },
      required: ['endpointId'],
    },
  },
  {
    name: 'call_stage_endpoint',
    description:
      'Call a Stage endpoint through Prizlo edge guardrails (read-only default, Prod blocked, untrusted response framing).',
    inputSchema: {
      type: 'object',
      properties: {
        endpointId: { type: 'string' },
        pathParams: { type: 'object', additionalProperties: { type: 'string' } },
        queryParams: { type: 'object', additionalProperties: { type: 'string' } },
        body: { type: 'object' },
        stageBearerToken: {
          type: 'string',
          description: 'Optional actor Bearer JWT forwarded ONLY to Stage API.',
        },
      },
      required: ['endpointId'],
    },
  },
];

function jsonRpcResult(id: string | number | null | undefined, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200,
): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }),
    {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    },
  );
}

export async function handleMcpRequest(
  request: Request,
  env: PrizloEnv,
  manifest: PrizloManifest,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'POST, DELETE, OPTIONS' },
    });
  }
  if (request.method === 'DELETE') {
    return new Response(null, { status: 204 });
  }
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { Allow: 'POST, DELETE, OPTIONS' },
    });
  }

  const token = await verifyMcpBearerToken(request, env);
  if (!token) {
    return jsonRpcError(null, -32001, 'Unauthorized: valid 24h Prizlo MCP token required', 401);
  }

  let rpc: JsonRpcRequest;
  try {
    rpc = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, -32700, 'Parse error', 400);
  }

  if (rpc.method === 'initialize') {
    return jsonRpcResult(rpc.id, {
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: {
        name: 'prizlo-mcp',
        version: '0.1.1',
        manifestSha256: manifest.manifestSha256,
      },
    });
  }

  if (rpc.method === 'notifications/initialized') {
    return new Response(null, { status: 202 });
  }

  if (rpc.method === 'ping') {
    return jsonRpcResult(rpc.id, {});
  }

  if (rpc.method === 'tools/list') {
    return jsonRpcResult(rpc.id, { tools: META_TOOLS });
  }

  if (rpc.method === 'tools/call') {
    const toolName = String(rpc.params?.name || '');
    const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;

    if (toolName === 'search_endpoints') {
      const query = String(args.query || '').toLowerCase();
      const modFilter = args.module ? String(args.module).toLowerCase() : null;
      const matches = manifest.endpoints
        .filter((ep) => !modFilter || ep.module.toLowerCase() === modFilter)
        .filter(
          (ep) =>
            !query ||
            ep.id.toLowerCase().includes(query) ||
            ep.summary.toLowerCase().includes(query) ||
            ep.module.toLowerCase().includes(query),
        )
        .slice(0, 25)
        .map((ep) => ({
          id: ep.id,
          module: ep.module,
          summary: ep.summary,
          requiresAuth: ep.requiresAuth,
          allowMcpMutation: ep.allowMcpMutation,
        }));
      return jsonRpcResult(rpc.id, {
        content: [{ type: 'text', text: JSON.stringify(matches, null, 2) }],
      });
    }

    if (toolName === 'get_endpoint_schema') {
      const endpointId = String(args.endpointId || '');
      const ep = manifest.endpoints.find((e) => e.id === endpointId);
      if (!ep) {
        return jsonRpcResult(rpc.id, {
          content: [{ type: 'text', text: `Endpoint not found: ${endpointId}` }],
          isError: true,
        });
      }
      return jsonRpcResult(rpc.id, {
        content: [{ type: 'text', text: JSON.stringify(ep, null, 2) }],
      });
    }

    if (toolName === 'call_stage_endpoint') {
      const endpointId = String(args.endpointId || '');
      const ep = manifest.endpoints.find((e) => e.id === endpointId);
      if (!ep) {
        return jsonRpcResult(rpc.id, {
          content: [{ type: 'text', text: `Endpoint not found: ${endpointId}` }],
          isError: true,
        });
      }
      try {
        assertMcpCallAllowed(ep, env.MCP_ALLOW_MUTATIONS);
        const safeOrigin = assertSafeStageOrigin(env.STAGE_API_ORIGIN);
        let resolvedPath = ep.path;
        const pathParams = (args.pathParams ?? {}) as Record<string, string>;
        for (const [k, v] of Object.entries(pathParams)) {
          resolvedPath = resolvedPath.replace(`{${k}}`, encodeURIComponent(String(v)));
        }
        const target = new URL(`${manifest.stageBasePath}${resolvedPath}`, safeOrigin);
        const queryParams = (args.queryParams ?? {}) as Record<string, string>;
        for (const [k, v] of Object.entries(queryParams)) {
          target.searchParams.set(k, String(v));
        }

        const headers = new Headers({ Accept: 'application/json' });
        if (args.stageBearerToken) {
          headers.set('Authorization', `Bearer ${String(args.stageBearerToken)}`);
        }
        const init: RequestInit = { method: ep.method, headers, redirect: 'manual' };
        if (ep.method !== 'GET' && ep.method !== 'HEAD' && args.body !== undefined) {
          headers.set('Content-Type', 'application/json');
          init.body = JSON.stringify(args.body);
        }

        const stageRes = await fetch(target.toString(), init);
        const rawText = await stageRes.text();
        let parsedBody: unknown = rawText;
        try {
          parsedBody = JSON.parse(rawText);
        } catch {
          // Keep raw string when response is non-JSON.
        }
        return jsonRpcResult(rpc.id, {
          content: [
            {
              type: 'text',
              text: frameUntrustedApiResponse(stageRes.status, ep.id, parsedBody),
            },
          ],
          isError: stageRes.status >= 400,
        });
      } catch (err) {
        return jsonRpcResult(rpc.id, {
          content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
          isError: true,
        });
      }
    }

    return jsonRpcError(rpc.id, -32601, `Unknown tool: ${toolName}`);
  }

  return jsonRpcError(rpc.id, -32601, `Method not found: ${rpc.method}`);
}
