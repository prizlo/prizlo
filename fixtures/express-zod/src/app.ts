import express from 'express';
import { groupsRouter } from './routes/groups.js';

const app = express();
app.use('/api/v1', groupsRouter);
export default app;
