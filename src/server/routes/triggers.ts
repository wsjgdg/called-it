import { Hono } from 'hono';
import type { Context } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { context, scheduler } from '@devvit/web/server';
import { createPost } from '../core/post';

export const triggers = new Hono();

/** Midnight UTC. The puzzle rolls over at the same moment, so the post and the answer agree. */
const DAILY_CRON = '0 0 * * *';
const DAILY_TASK = 'daily-post';

/**
 * Register the daily cron, once.
 *
 * `listJobs` before `runJob` because both install and upgrade land here: without the guard every
 * upgrade would add another cron, and the subreddit would get two posts a day, then three.
 */
async function ensureDailySchedule(): Promise<string> {
  const existing = await scheduler.listJobs();
  if (existing.some((job) => job.name === DAILY_TASK))
    return 'already scheduled';
  await scheduler.runJob({ name: DAILY_TASK, cron: DAILY_CRON });
  return 'scheduled';
}

async function triggerType(c: Context): Promise<string> {
  const input = await c.req.json<OnAppInstallRequest>().catch(() => null);
  return input?.type ?? 'unknown';
}

triggers.post('/on-app-install', async (c) => {
  try {
    const [post, schedule] = await Promise.all([
      createPost(),
      ensureDailySchedule().catch(
        (e: unknown) => `schedule failed: ${String(e)}`
      ),
    ]);
    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Post ${post.id} in ${context.subredditName}; daily post ${schedule}`,
      },
      200
    );
  } catch (error) {
    console.error(`[on-app-install] failed: ${error}`);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to create the first post' },
      400
    );
  }
});

/**
 * Upgrades only re-arm the schedule.
 *
 * Creating a post here is what produced duplicate posts during development: every `devvit install`
 * on an existing install is an upgrade, and each one added another copy of the same post.
 */
triggers.post('/on-app-upgrade', async (c) => {
  const kind = await triggerType(c);
  try {
    const schedule = await ensureDailySchedule();
    return c.json<TriggerResponse>(
      { status: 'success', message: `${kind}: daily post ${schedule}` },
      200
    );
  } catch (error) {
    console.error(`[on-app-upgrade] failed: ${error}`);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to re-arm the daily post' },
      400
    );
  }
});
