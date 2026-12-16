import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
export const notificationsRouter = Router();
notificationsRouter.get('/notifications', authenticate, (_req,res)=>res.json({ items:[], page:1, pageSize:0, total:0 }));
notificationsRouter.patch('/notifications/:id/read', authenticate, (_req,res)=>res.json({ ok:true }));
notificationsRouter.post('/notifications/read-all', authenticate, (_req,res)=>res.json({ ok:true }));
notificationsRouter.get('/me/notification-preferences', authenticate, (_req,res)=>res.json({}));
notificationsRouter.put('/me/notification-preferences', authenticate, (req,res)=>res.json(req.body||{}));
