import { describe, expect, it } from 'vitest';
import { scanVirtualFiles, toHoppscotchBundle } from '../src/index.js';

describe('@prizlo/core scanners', () => {
  it('scans Express routes with mounted prefix, auth middleware, Zod schema, and inline override', async () => {
    const manifest = await scanVirtualFiles({
      'package.json': JSON.stringify({ dependencies: { express: '^4.21.0', zod: '^3.23.0' } }),
      'src/app.ts': `
        import express from 'express';
        import { groupsRouter } from './routes/groups';
        const app = express();
        app.use('/api/v1', groupsRouter);
      `,
      'src/routes/groups.ts': `
        import { Router } from 'express';
        import { z } from 'zod';
        export const groupsRouter = Router();
        const CreateGroupSchema = z.object({
          name: z.string().min(3).max(30),
          communityId: z.string().uuid(),
          note: z.string().optional(),
        });
        groupsRouter.get('/groups/:groupId', requireAuth, (req, res) => res.json({}));
        groupsRouter.post('/groups', requireAuth, validateBody(CreateGroupSchema), (req, res) => res.json({}));
        // @prizlo POST /groups/bulk auth=true allowMcpMutation=true summary="Bulk Create Groups"
      `,
    });

    expect(manifest.framework).toBe('express');
    expect(manifest.endpoints).toHaveLength(3);

    const getEp = manifest.endpoints.find((e) => e.id === 'GET:/api/v1/groups/{groupId}');
    expect(getEp?.requiresAuth).toBe(true);
    expect(getEp?.allowMcpMutation).toBe(false);
    expect(getEp?.params[0]).toMatchObject({ name: 'groupId', location: 'path', required: true });

    const postEp = manifest.endpoints.find((e) => e.id === 'POST:/api/v1/groups');
    expect(postEp?.requiresAuth).toBe(true);
    expect((postEp?.bodySchema as { required?: string[] })?.required).toEqual([
      'name',
      'communityId',
    ]);
    expect(postEp?.bodyExample?.communityId).toBe('00000000-0000-4000-8000-000000000000');

    const bulkEp = manifest.endpoints.find((e) => e.id === 'POST:/groups/bulk');
    expect(bulkEp?.summary).toBe('Bulk Create Groups');
    expect(bulkEp?.allowMcpMutation).toBe(true);
  });

  it('scans Next.js App Router API routes with dynamic params and Zod parsing', async () => {
    const manifest = await scanVirtualFiles({
      'app/api/items/route.ts': `
        import { z } from 'zod';
        const ItemSchema = z.object({ title: z.string().min(2), count: z.number().int().min(1) });
        export async function GET() { return Response.json([]); }
        export async function POST(req: Request) {
          const session = await auth();
          const data = ItemSchema.parse(await req.json());
          return Response.json(data);
        }
      `,
      'app/api/items/[id]/route.ts': `
        export async function DELETE() { return new Response(null, { status: 204 }); }
      `,
    });

    expect(manifest.framework).toBe('nextjs');
    expect(manifest.endpoints.map((e) => e.id)).toEqual([
      'GET:/api/items',
      'POST:/api/items',
      'DELETE:/api/items/{id}',
    ]);

    const postItem = manifest.endpoints.find((e) => e.id === 'POST:/api/items');
    expect(postItem?.requiresAuth).toBe(true);
    expect(postItem?.bodyExample).toMatchObject({ title: 'example-title', count: 1 });
  });

  it('scans FastAPI routes, APIRouter prefixes, Depends auth, and Pydantic BaseModels', async () => {
    const manifest = await scanVirtualFiles({
      'app/main.py': `
from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

app = FastAPI()
router = APIRouter(prefix="/v1/projects")

class CreateProject(BaseModel):
    name: str
    seats: int
    description: Optional[str] = None

@router.get("/{project_id}")
async def get_project(project_id: UUID, include_meta: bool = False, user = Depends(get_current_user)):
    return {}

@router.post("/")
async def create_project(payload: CreateProject, user = Depends(get_current_user)):
    return {}
      `,
    });

    expect(manifest.framework).toBe('fastapi');
    expect(manifest.endpoints).toHaveLength(2);
    const getEp = manifest.endpoints.find((e) => e.id === 'GET:/v1/projects/{project_id}');
    expect(getEp?.requiresAuth).toBe(true);
    expect(getEp?.params.map((p) => `${p.location}:${p.name}`)).toEqual([
      'path:project_id',
      'query:include_meta',
    ]);
    const postEp = manifest.endpoints.find((e) => e.id === 'POST:/v1/projects');
    expect((postEp?.bodySchema as { required?: string[] })?.required).toEqual(['name', 'seats']);
  });

  it('applies .prizlo.overrides.json and exports valid Hoppscotch v6 + v2 bundle without secrets', async () => {
    const manifest = await scanVirtualFiles({
      'package.json': '{"dependencies":{"express":"^4"}}',
      'routes.js': `
        app.get('/health', (req, res) => res.send('ok'));
        app.get('/users', requireAuth, (req, res) => res.json([]));
      `,
      '.prizlo.overrides.json': JSON.stringify({
        'GET:/health': { ignore: true },
        'GET:/users': { summary: 'List Users' },
      }),
    });

    expect(manifest.endpoints.map((e) => e.id)).toEqual(['GET:/users']);
    const bundle = toHoppscotchBundle(manifest, 'Demo');
    expect(bundle.collection.v).toBe(6);
    expect(bundle.environments).toHaveLength(4);
    for (const env of bundle.environments) {
      expect(env.v).toBe(2);
      const vars = env.variables as Array<{
        secret: boolean;
        initialValue: string;
        currentValue: string;
      }>;
      for (const v of vars) {
        if (v.secret) {
          expect(v.initialValue).toBe('');
          expect(v.currentValue).toBe('');
        }
      }
    }
  });
});
