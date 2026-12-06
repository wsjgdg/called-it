# Called It

**One real comment a day. Guess how many upvotes it got.**

A daily guessing game that runs as a Reddit app. Every day it picks one real, unedited comment
from a real thread, hides the score, and asks you to place it in one of four upvote bands. Pick,
see the number, see how the rest of the community called it.

→ Play it: [r/precedent_daily_dev](https://www.reddit.com/r/precedent_daily_dev/comments/1ydbq7i/called_it_how_many_upvotes_did_this_comment_get/) · [25-second demo](https://youtu.be/s4D4202vguw)

---

## The loop

1. The post shows **one comment** — verbatim, trimmed to a readable length, with its author and
   the thread it came from.
2. Four bands: e.g. `310 – 590`, `590 – 1.1k`, `1.1k – 2.1k`, `2.1k+`.
3. You pick. The score counts up to the real value, the band lights up, and a distribution shows
   what everyone else picked.
4. **Post your result into the thread** — the score spoiler-wrapped, as yourself — or copy
   it if you would rather not comment. Then keep the streak and come back tomorrow.

No writing, no typing, no luck — you are reading a room, and the room already voted.

## Why it is not a quiz

Two decisions do all the work, and both are about **fairness** rather than features.

**The score is a frozen snapshot, not a live read.** Reddit votes move constantly — a probe during
development watched a top comment go 3685 → 3695 → 3697 inside ten seconds. If the answer were read
at request time, a player who was right at 09:00 would be wrong at 09:01. So the score is captured
once when the day's puzzle is built, stored with the puzzle, and every comparison is against that
number. Everyone plays the same number, all day, in every timezone.

**The puzzle is seeded by the date.** `hash32("2026-12-05")` drives both which comment is chosen and
which of the four bands holds the answer. Two first-requests arriving at the same millisecond
therefore build the _same_ puzzle, so the race needs no lock — and nobody can reroll a puzzle they
dislike by refreshing.

## How it is built

| Layer    | Choice                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------- |
| Platform | Devvit (Reddit Developer Platform)                                                                  |
| Client   | React 19 + Tailwind 4, built by Vite into `dist/client`                                             |
| Server   | Hono on `@devvit/web/server`, bundled to `dist/server/index.cjs`                                    |
| Storage  | Devvit Redis (`daily:v2:<date>`, `guesses:<date>`, `dist:<date>`, `streak:<user>`, `shared:<date>`) |
| Source   | `reddit.getHotPosts` + `reddit.getComments` from the platform's own client                          |
| Schedule | Devvit Scheduler, `daily-post` at `0 0 * * *` (UTC)                                                 |

```
post (custom post, splash → expanded game)
        │
        ├── GET  /api/daily   → today's puzzle + your state
        ├── POST /api/guess   → records one pick, returns the answer
        └── POST /api/share   → posts the result as a comment, as the player
                    │
                    └── redis: puzzle snapshot · per-user guess · distribution · streak

scheduler (0 0 * * *) ──► /internal/jobs/daily-post ──► a new post every midnight UTC
```

`src/shared/api.ts` is the contract between the two halves, and it is written so that _"did we leak
the answer"_ is a **type-level** question: `correctIndex` and `actualScore` are `number | null`, null
on the first read, filled only once a guess is on record. A client that has not guessed cannot read
the answer out of the network tab, because the answer is not in the payload.

## Design notes

- **Bands are built around the answer, not around the number line.** Edge _i_ sits at
  `score × 1.9^(i − correctIndex − 0.5)`, which places the true score strictly inside band
  `correctIndex` for every possible index. The answer lands in a random band each day, so "always
  pick the third button" is not a strategy. Edges are rounded to two significant figures so the
  buttons read `140`, not `137.83`, and the invariant is re-asserted after rounding.
- **The comment pool is the top of a real thread**, not a random draw from the whole section: a
  comment nobody read has a score that says nothing about the writing. Bodies under 60 characters,
  removed comments, and `[deleted]` are filtered out.
- **Guesses are idempotent.** A second guess the same day returns the same state instead of counting
  twice, which is what makes a double-click or a reload harmless.
- **A streak only survives if the previous guess was literally yesterday.** Guessing after a gap
  starts again at 1 rather than silently continuing.
- **A new post every midnight UTC.** A date-seeded puzzle that only changes _inside_ one post
  is invisible: the community feed looks static even though the content is new. The cron is
  armed from the install trigger and only re-armed on upgrade (`scheduler.listJobs()` first),
  because an upgrade that creates another post is how you end up with two of everything.
- **The result is posted as the player, not as the app.** `permissions.reddit` uses
  `scope: "user"` plus `asUser: ["SUBMIT_COMMENT"]`, so the thread fills with people rather
  than one bot talking to itself. The score is spoiler-wrapped (`>!505 upvotes!<`) so the
  thread stays readable for someone who has not played yet, and a second tap is a no-op
  rather than a second comment.
- **Four subreddits, tried in a seeded order.** Any one of them can be quiet, unavailable, or have
  nothing that passes the filters at 3 a.m.; the walk keeps the day's puzzle from depending on a
  single request succeeding.
- **A topic blocklist guards the pick.** Hot pages are unpredictable: the first day this shipped, the
  date seed landed on an AskReddit thread about a mass shooter. Every candidate is now checked
  against a word-boundary list covering death, violence, sex crime, and political flashpoints —
  applied to the post title as well as the comment body, because the card prints the title. The
  list is intentionally blunt: losing a good comment is cheaper than opening the game with a bad one.

## Run it

```bash
npm install
npm run build          # vite build → dist/client + dist/server
npx devvit upload      # version bump
npx devvit install <subreddit>
```

Requires Node ≥ 22 and a Reddit account connected to the developer platform (`npx devvit login`).
`npm run dev` starts a playtest session with live logs.

## Limits, stated plainly

- The comment is truncated at 320 characters on a word boundary; the full text is one tap away.
- Playtest subreddits are private by default. The demo community here was made public explicitly,
  because a submission link that lands on a login wall is not a submission.
- Votes on Reddit are not stable over days. The snapshot is what makes the game honest; it also
  means a comment's score a week later will not match the puzzle.
