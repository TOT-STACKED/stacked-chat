import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { principalOf } from '../access.js';
import { badRequest, forbidden } from '../../lib/errors.js';
import { Id, SECURITY } from '../schemas.js';
import { isPushEndpoint, type Push } from './service.js';

const Sub = z.object({
  org_id: Id,
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** Phone notifications: the public key the browser needs, and saving or removing this device. */
export async function pushRoutes(app: FastifyInstance, opts: { push: Push | null }) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get('/api/v1/push/key', { schema: { tags: ['identity'], summary: 'The public key for phone notifications (null when they are switched off)', response: { 200: z.object({ public_key: z.string().nullable() }) } } },
    async () => ({ public_key: opts.push?.publicKey ?? null }));

  r.post('/api/v1/push/subscriptions', { preHandler: app.authenticate, schema: { tags: ['identity'], summary: 'Turn on notifications for this device', security: SECURITY, body: Sub, response: { 204: z.null() } } },
    async (req, reply) => {
      const p = principalOf(req);
      if (p.kind !== 'user') throw forbidden('Notifications are for people, not API keys');
      if (!opts.push) throw badRequest('Notifications are not switched on');
      if (!p.memberships.some((m) => m.orgId === req.body.org_id)) throw forbidden('You are not part of that company');
      if (!isPushEndpoint(req.body.endpoint)) throw badRequest('That is not a notification address this app can use');
      await opts.push.store.upsert({ org_id: req.body.org_id, email: p.email, endpoint: req.body.endpoint, p256dh: req.body.keys.p256dh, auth: req.body.keys.auth });
      return reply.status(204).send(null);
    });

  r.delete('/api/v1/push/subscriptions', { preHandler: app.authenticate, schema: { tags: ['identity'], summary: 'Turn off notifications for this device', security: SECURITY, body: z.object({ endpoint: z.string().url().max(1000) }), response: { 204: z.null() } } },
    async (req, reply) => {
      const p = principalOf(req);
      if (p.kind !== 'user') throw forbidden('Notifications are for people, not API keys');
      await opts.push?.store.remove(req.body.endpoint, p.email);
      return reply.status(204).send(null);
    });
}
