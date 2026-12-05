import { Hono } from 'hono';
import { context } from '@devvit/web/server';
import { createPost } from '../core/post';

export const jobs = new Hono();

/**
 * The daily post.
 *
 * A date-seeded puzzle that only changes inside one post is invisible: the community feed looks
 * static even though the content is new. This job drops a fresh post every midnight UTC, so the
 * game has a place in the feed each day and the thread starts empty again.
 *
 * The cron is registered from the install/upgrade triggers rather than here, because a job that
 * only exists while someone happens to open the app is not a schedule.
 */
jobs.post('/daily-post', async (c) => {
  try {
    const post = await createPost();
    console.log(`[daily-post] created ${post.id} in ${context.subredditName}`);
    return c.json({ status: 'ok', postId: post.id }, 200);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[daily-post] failed in ${context.subredditName}: ${detail}`);
    return c.json({ status: 'error', message: detail }, 500);
  }
});
