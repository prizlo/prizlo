import { Router } from 'express';
import { z } from 'zod';

export const groupsRouter = Router();

const CreateGroupSchema = z.object({
  name: z.string().min(3).max(30),
  communityId: z.string().uuid(),
  description: z.string().optional(),
});

groupsRouter.get('/groups/:groupId', requireAuth, (req, res) => {
  res.json({ id: req.params.groupId });
});

groupsRouter.post('/groups', requireAuth, validateBody(CreateGroupSchema), (req, res) => {
  res.status(201).json(req.body);
});

// @prizlo GET /health auth=false summary="Health Check"
