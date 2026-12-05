import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api';
import { jobs } from './routes/jobs';
import { menu } from './routes/menu';
import { share } from './routes/share';
import { triggers } from './routes/triggers';

const app = new Hono();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/jobs', jobs);
internal.route('/triggers', triggers);

app.route('/api', api);
app.route('/api', share);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
