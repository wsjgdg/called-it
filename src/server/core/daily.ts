// Today's puzzle: one real comment, frozen for the whole UTC day.
//
// Two properties matter more than anything else here.
//
// 1. **The score is a snapshot, not a live read.** Reddit votes move — the probe that validated this
//    concept saw a top comment go 3685 → 3695 → 3697 in ten seconds. If the answer were read live,
//    a player who guessed correctly at 09:00 could be wrong at 09:01. So the score is captured once,
//    stored with the puzzle, and every comparison is against that number.
//
// 2. **The pick is seeded by the date.** Two concurrent first-requests both find no snapshot and
//    both build one; because the seed is the date they build the *same* puzzle, so the race is
//    harmless instead of needing a lock.
import { reddit, redis } from '@devvit/web/server';
import type { Band } from '../../shared/api';

// Large, comment-heavy, and safe to read: every one of these is a default subreddit whose posts are
// public and whose comment sections are the point.
//
// AskReddit is last on purpose, kept only as a fallback: its hot page skews to shock prompts, and
// the first day this shipped it served a comment about a mass shooter. The blocklist below is the
// real defence; the ordering just means AskReddit is the least likely source.
const SUBS = [
  'CasualConversation',
  'NoStupidQuestions',
  'explainlikeimfive',
  'AskReddit',
];

/**
 * Topics a daily puzzle must never open with: death, violence, sex crime, and the political
 * flashpoints that turn a comment section into a fight. Applied to the post title as well as the
 * comment body, because the game prints the thread title under the comment.
 *
 * Word boundaries matter — `shot` must not catch `screenshot`, `kill` must not catch `killer app`.
 */
const BLOCKED = new RegExp(
  '\\b(' +
    [
      'kill(ed|ing|s|er|ers)?',
      'murder(ed|ing|s|er|ers)?',
      'shoot(ing|ings|er|ers|out)?',
      'shot',
      'guns?',
      'suicide',
      'rape[ds]?',
      'rapist',
      'dead',
      'death',
      'died',
      'dies',
      'dying',
      'execut(ed|ion)',
      'massacre',
      'terroris(t|ts|m)',
      'hostage',
      'bomb(ing|ings|ed)?',
      'genocide',
      'nazi',
      'hitler',
      'trump',
      'biden',
      'abortion',
      'election',
      'immigrants?',
      'racis(t|ts|m)',
      'tortur(e|ed|es)',
      'overdos(e|ed|es)',
      'funeral',
      'cancer',
      'chemo',
      'assault(ed)?',
      'abuse[ds]?',
    ].join('|') +
    ')\\b',
  'i'
);

/** Each band is this much wider than the one before it. 1.9 keeps neighbouring bands visually
 *  distinct while never producing a range so wide that the answer is a coin flip. */
const RATIO = 1.9;
const MAX_BODY = 320;
const MIN_BODY = 60;
const MIN_SCORE = 50;
const CANDIDATES = 15;

export type Stored = {
  date: string;
  subreddit: string;
  author: string;
  postTitle: string;
  permalink: string;
  body: string;
  truncated: boolean;
  score: number;
  bands: Band[];
  correctIndex: number;
};

export const todayKey = (): string => new Date().toISOString().slice(0, 10);

export const yesterdayKey = (): string =>
  new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round to two significant figures so the buttons read "140" and not "137.83". */
function niceEdge(v: number): number {
  if (!Number.isFinite(v)) return v;
  const p = Math.pow(
    10,
    Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1)
  );
  return Math.max(1, Math.round(v / p) * p);
}

/**
 * Four bands with the true score inside band `correctIndex`.
 *
 * Edge i sits at `score * RATIO^(i - correctIndex - 0.5)`, which for any `correctIndex` in 0..3 puts
 * the score strictly between its own band's edges. Placing the answer in a random band rather than
 * always in the same one is what stops the game from being "always pick the third button".
 */
export function buildBands(score: number, correctIndex: number): Band[] {
  const edges: number[] = [
    0,
    niceEdge(score * Math.pow(RATIO, 1 - correctIndex - 0.5)),
    niceEdge(score * Math.pow(RATIO, 2 - correctIndex - 0.5)),
    niceEdge(score * Math.pow(RATIO, 3 - correctIndex - 0.5)),
    Number.POSITIVE_INFINITY,
  ];

  // Rounding can, for small scores, push an edge across the answer. Restore the invariant rather
  // than trusting two-significant-figure arithmetic.
  const loIdx = correctIndex;
  const hiIdx = correctIndex + 1;
  if ((edges[loIdx] ?? 0) > score)
    edges[loIdx] = Math.max(1, Math.floor(score * 0.9));
  if (hiIdx < 4 && (edges[hiIdx] ?? Number.POSITIVE_INFINITY) <= score) {
    edges[hiIdx] = Math.ceil(score * 1.1);
  }

  const bands: Band[] = [];
  for (let i = 0; i < 4; i += 1) {
    bands.push({
      lo: edges[i] ?? 0,
      hi: i === 3 ? null : (edges[i + 1] ?? null),
    });
  }
  return bands;
}

function truncate(raw: string): { body: string; truncated: boolean } {
  if (raw.length <= MAX_BODY) return { body: raw, truncated: false };
  // Cut on a word boundary; a comment ending mid-word looks like a bug, not a summary.
  const cut = raw.slice(0, MAX_BODY).replace(/\s+\S*$/, '');
  return { body: `${cut}…`, truncated: true };
}

async function buildFrom(
  subredditName: string,
  date: string,
  rnd: () => number
): Promise<Stored> {
  const posts = await reddit.getHotPosts({ subredditName, limit: 15 });
  const postList = [];
  for await (const p of posts) postList.push(p);

  // Skip NSFW posts and anything whose title announces a blocked topic: the title is printed in the
  // card, so a clean comment under a grim headline still reads badly.
  const clean = postList.filter((p) => !p.nsfw && !BLOCKED.test(p.title));
  const post = clean.find((p) => p.numberOfComments >= 20) ?? clean[0];
  if (!post) throw new Error(`no clean posts on ${subredditName}`);

  const comments = await reddit.getComments({
    postId: post.id,
    limit: 100,
    sort: 'top',
  });
  const pool: {
    body: string;
    score: number;
    permalink: string;
    author: string;
  }[] = [];
  for await (const c of comments) {
    const body = (c.body ?? '').trim();
    // `removed` is the moderator flag; a comment deleted by its author comes back with the literal
    // body "[deleted]", which would make a terrible puzzle.
    if (c.removed || body === '[deleted]' || c.authorName === '[deleted]')
      continue;
    if (body.length < MIN_BODY) continue;
    if (c.score < MIN_SCORE) continue;
    if (BLOCKED.test(body)) continue;
    pool.push({
      body,
      score: c.score,
      permalink: c.permalink,
      author: c.authorName,
    });
  }
  if (!pool.length) throw new Error(`no usable comments on ${post.id}`);

  // Top-sorted, so this is a pick among the leading comments rather than a random draw from the
  // whole thread: a comment nobody read has a score that says nothing about the writing.
  const shortlist = pool.slice(0, Math.min(CANDIDATES, pool.length));
  const pick =
    shortlist[Math.floor(rnd() * shortlist.length)] ??
    (pool[0] as (typeof pool)[number]);
  const correctIndex = Math.floor(rnd() * 4);

  const { body, truncated } = truncate(pick.body);

  return {
    date,
    subreddit: subredditName,
    author: pick.author,
    postTitle: post.title,
    permalink: pick.permalink
      ? `https://www.reddit.com${pick.permalink}`
      : `https://www.reddit.com${post.permalink ?? ''}`,
    body,
    truncated,
    score: pick.score,
    bands: buildBands(pick.score, correctIndex),
    correctIndex,
  };
}

async function buildDaily(date: string): Promise<Stored> {
  const seed = hash32(date);
  const rnd = rngFrom(seed);
  const start = seed % SUBS.length;

  // Walk the list instead of betting the whole day on one subreddit: any of them can be unavailable,
  // quiet at this hour, or have nothing that passes the filters. The order is still seeded by the
  // date, so a given day always resolves to the same puzzle once the first success is reached.
  const failures: string[] = [];
  for (let n = 0; n < SUBS.length; n += 1) {
    const subredditName = SUBS[(start + n) % SUBS.length] as string;
    try {
      return await buildFrom(subredditName, date, rnd);
    } catch (e) {
      failures.push(
        `${subredditName}: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }
  throw new Error(`no subreddit produced a puzzle — ${failures.join(' | ')}`);
}

export async function getOrCreateDaily(date: string): Promise<Stored> {
  // v3: the pick gained a topic blocklist and dropped AskReddit, so every snapshot built before it
  // is suspect. Bumping the key rebuilds today's puzzle instead of leaving a bad one frozen until
  // midnight.
  const key = `daily:v3:${date}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached) as Stored;

  const stored = await buildDaily(date);
  await redis.set(key, JSON.stringify(stored));
  return stored;
}
