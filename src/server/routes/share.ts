import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import { getOrCreateDaily, todayKey } from '../core/daily';
import type { ErrorResponse } from '../../shared/api';

export const share = new Hono();

const fmt = (n: number): string => n.toLocaleString('en-US');

const bandText = (lo: number, hi: number | null): string =>
  hi === null ? `${fmt(lo)}+` : `${fmt(lo)} – ${fmt(hi)}`;

const int = (raw: string | undefined | null, fallback = 0): number => {
  const n = parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Post the result as a comment, as the player.
 *
 * Two decisions here:
 *
 * 1. The score is wrapped in Reddit's spoiler markup (`>!…!<`), so the thread stays readable for
 *    someone who has not played yet. That is the whole reason a daily game works as a comment
 *    section — the comments are the second half of the game, not an afterthought.
 * 2. The app runs with `permissions.reddit.scope: "user"`, so a comment lands under the player's
 *    own name instead of the app's, and the thread fills with people rather than one bot talking to
 *    itself. (`runAs: 'USER'` is the older switch for this and is no longer wired up.)
 */
share.post('/share', async (c) => {
  const date = todayKey();
  const daily = await getOrCreateDaily(date);
  const user = (await reddit.getCurrentUsername()) ?? 'anonymous';
  const guess = await redis.hGet(`guesses:${date}`, user);

  if (guess === undefined || guess === null) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Call a band first' },
      400
    );
  }

  const postId = context.postId;
  if (!postId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'No post to comment on' },
      400
    );
  }

  const chosen = int(guess);
  const won = chosen === daily.correctIndex;
  const band = daily.bands[chosen];
  const streak = int(await redis.get(`streak:${user}`));
  const text =
    `>!${fmt(daily.score)} upvotes!< — I called **${bandText(band?.lo ?? 0, band?.hi ?? null)}**. ` +
    `${won ? '🎯 Called it.' : '📉 Missed it.'} Streak ${streak}.`;

  // A second tap should not leave a second comment in the thread.
  const already = await redis.hGet(`shared:${date}`, user);
  if (already !== undefined && already !== null) {
    return c.json({ status: 'ok', text, already: true }, 200);
  }

  try {
    const comment = await reddit.submitComment({
      id: postId,
      text,
      runAs: 'USER',
    });
    await redis.hSet(`shared:${date}`, { [user]: comment.id });
    return c.json({ status: 'ok', text, already: false }, 200);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[share] failed for ${user}: ${detail}`);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Could not post your result' },
      500
    );
  }
});
