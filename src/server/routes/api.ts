import { Hono } from 'hono';
import { reddit, redis } from '@devvit/web/server';
import {
  getOrCreateDaily,
  todayKey,
  yesterdayKey,
  type Stored,
} from '../core/daily';
import type { DailyState, ErrorResponse, GuessRequest } from '../../shared/api';

export const api = new Hono();

const BAND_COUNT = 4;

const username = async (): Promise<string> =>
  (await reddit.getCurrentUsername()) ?? 'anonymous';

const int = (raw: string | undefined | null, fallback = 0): number => {
  const n = parseInt(raw ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * One read that serves both "what is today's puzzle" and "how did I do".
 *
 * The answer fields stay null until a guess exists for this user, so the client cannot read the
 * score out of the network tab before deciding.
 */
async function readState(
  date: string,
  daily: Stored,
  user: string
): Promise<DailyState> {
  const [guess, streak, dist, shared] = await Promise.all([
    redis.hGet(`guesses:${date}`, user),
    redis.get(`streak:${user}`),
    redis.hGetAll(`dist:${date}`),
    redis.hGet(`shared:${date}`, user),
  ]);

  const guessed = guess !== undefined && guess !== null;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < BAND_COUNT; i += 1) counts[i] = int(dist?.[String(i)]);

  return {
    type: 'daily',
    date,
    comment: daily.body,
    truncated: daily.truncated,
    bands: daily.bands,
    source: {
      subreddit: daily.subreddit,
      author: daily.author,
      postTitle: daily.postTitle,
      permalink: daily.permalink,
    },
    streak: int(streak),
    alreadyGuessed: guessed,
    chosen: guessed ? int(guess) : null,
    correctIndex: guessed ? daily.correctIndex : null,
    actualScore: guessed ? daily.score : null,
    distribution: guessed ? counts : null,
    shared: shared !== undefined && shared !== null,
  };
}

api.get('/daily', async (c) => {
  const date = todayKey();
  try {
    const [daily, user] = await Promise.all([
      getOrCreateDaily(date),
      username(),
    ]);
    return c.json<DailyState>(await readState(date, daily, user));
  } catch (error) {
    // The detail goes to the log, not to the player. It was passed through during playtest because
    // `devvit logs` on this install does not forward new lines; now that the build path is proven
    // and the route is about to face strangers, the internals stay server-side.
    const detail =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    console.error(`[daily] failed for ${date}: ${detail}`);
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Today’s comment is not ready yet. Try again in a minute.',
      },
      500
    );
  }
});

api.post('/guess', async (c) => {
  const body = await c.req.json<GuessRequest>().catch(() => null);
  const index = body?.index;
  if (
    !Number.isInteger(index) ||
    index === undefined ||
    index < 0 ||
    index >= BAND_COUNT
  ) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'index must be 0..3' },
      400
    );
  }

  const date = todayKey();
  const daily = await getOrCreateDaily(date);
  const user = await username();

  // Idempotent: a second guess the same day returns the same state instead of counting twice, which
  // is what makes a double-click or a page reload harmless.
  const existing = await redis.hGet(`guesses:${date}`, user);
  if (existing === undefined || existing === null) {
    await redis.hSet(`guesses:${date}`, { [user]: String(index) });
    await redis.hIncrBy(`dist:${date}`, String(index), 1);

    // A streak only survives if the previous guess was *yesterday*. Guessing today after a gap of
    // two days starts again at 1 rather than silently continuing.
    const [prev, lastDay] = await Promise.all([
      redis.get(`streak:${user}`),
      redis.get(`streakday:${user}`),
    ]);
    const next = lastDay === yesterdayKey() ? int(prev) + 1 : 1;
    await Promise.all([
      redis.set(`streak:${user}`, String(next)),
      redis.set(`streakday:${user}`, date),
    ]);
  }

  return c.json<DailyState>(await readState(date, daily, user));
});
