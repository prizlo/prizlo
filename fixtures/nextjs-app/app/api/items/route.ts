import { z } from 'zod';

const CreateItemSchema = z.object({
  title: z.string().min(2).max(50),
  quantity: z.number().int().min(1),
});

export async function GET() {
  return Response.json([]);
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });
  const parsed = CreateItemSchema.parse(await req.json());
  return Response.json(parsed, { status: 201 });
}
