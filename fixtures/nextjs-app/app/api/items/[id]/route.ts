export async function GET() {
  return Response.json({ id: '1' });
}

export async function DELETE() {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });
  return new Response(null, { status: 204 });
}
