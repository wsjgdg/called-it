import './index.css';

import { StrictMode, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { navigateTo } from '@devvit/web/client';
import type { DailyState } from '../shared/api';

const fmt = (n: number): string => n.toLocaleString('en-US');

const bandLabel = (lo: number, hi: number | null): string =>
  hi === null ? `${fmt(lo)}+` : `${fmt(lo)}–${fmt(hi)}`;

/** Reddit's own vote arrow. Using it instead of a plain button border is most of what makes the
 *  four choices read as *votes* rather than as a form. */
const Arrow = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 20 20"
    className={className}
    aria-hidden="true"
    fill="currentColor"
  >
    <path d="M10 2.6 2.4 10.4h4.2v7h6.8v-7h4.2z" />
  </svg>
);

/** Deterministic avatar tint, so the same author keeps the same colour across sessions. */
const tint = (name: string): string => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1)
    h = (h * 31 + name.charCodeAt(i)) % 360;
  return `hsl(${h} 60% 45%)`;
};

/**
 * Count 0 → target on the frame clock.
 *
 * The reveal is the only moment of drama the game has, and a number that simply appears wastes it.
 * `active` gates the animation so a reload after guessing still replays it rather than snapping.
 */
const useCountUp = (
  target: number | null,
  active: boolean,
  ms = 850
): number => {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (target === null || !active) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const p = Math.min(1, (now - start) / ms);
      // ease-out-cubic: fast off the line, settles on the answer.
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, ms]);

  // Derived rather than reset inside the effect: setting state from an effect purely to undo the
  // previous run is the pattern React 19 lints against, and the caller only ever wants the animated
  // number while the reveal is on screen.
  return active && target !== null ? value : 0;
};

const Shell = ({
  children,
  centered = false,
}: {
  children: ReactNode;
  centered?: boolean;
}) => (
  <main
    className={`mx-auto flex min-h-screen w-full max-w-[560px] flex-col gap-4 bg-white px-4 pt-5 pb-8 text-gray-900 dark:bg-gray-950 dark:text-gray-100 ${
      // Before a guess the game is short; centering it keeps a tall expanded view from looking like
      // a page that failed to load. Once the reveal lands the column fills the frame on its own.
      centered ? 'justify-center' : ''
    }`}
  >
    {children}
  </main>
);

const Loading = () => (
  <Shell>
    <div className="animate-pulse">
      <div className="h-9 w-40 rounded-lg bg-gray-100 dark:bg-gray-800" />
      <div className="mt-5 h-28 rounded-2xl bg-gray-100 dark:bg-gray-800" />
      <div className="mt-4 grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-12 rounded-xl bg-gray-100 dark:bg-gray-800"
          />
        ))}
      </div>
    </div>
  </Shell>
);

/** The whole game: read one comment, pick one of four bands, see the answer. */
const App = () => {
  const [data, setData] = useState<DailyState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postedNow, setPostedNow] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch('/api/daily');
        const body = (await res.json()) as DailyState | { message?: string };
        if (!alive) return;
        if (!res.ok)
          throw new Error(
            ('message' in body && body.message) || 'Request failed'
          );
        setData(body as DailyState);
      } catch (e) {
        if (alive)
          setError(e instanceof Error ? e.message : 'Something went wrong');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const guess = useCallback(
    async (index: number) => {
      if (busy || !data || data.alreadyGuessed) return;
      setBusy(true);
      try {
        const res = await fetch('/api/guess', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ index }),
        });
        const body = (await res.json()) as DailyState;
        if (!res.ok) throw new Error('Guess rejected');
        setData(body);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Something went wrong');
      } finally {
        setBusy(false);
      }
    },
    [busy, data]
  );

  const revealed =
    data !== null &&
    data.alreadyGuessed &&
    data.correctIndex !== null &&
    data.actualScore !== null;
  const shownScore = useCountUp(data?.actualScore ?? null, revealed);
  const posted = postedNow || data?.shared === true;

  /**
   * Post the result. A failure here is not a reason to replace the whole game with an error
   * screen — the player has already guessed and the score is on screen — so it lands as one line
   * under the buttons.
   */
  const postResult = useCallback(async () => {
    if (posting || posted) return;
    setPosting(true);
    setShareError(null);
    try {
      const res = await fetch('/api/share', { method: 'POST' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        throw new Error(body?.message || 'Could not post your result');
      }
      setPostedNow(true);
    } catch (e) {
      setShareError(
        e instanceof Error ? e.message : 'Could not post your result'
      );
    } finally {
      setPosting(false);
    }
  }, [posting, posted]);

  if (error) {
    return (
      <Shell>
        <div className="mt-16 rounded-2xl border border-gray-200 p-6 text-center dark:border-gray-800">
          <p className="text-sm text-gray-700 dark:text-gray-200">{error}</p>
          <button
            className="mt-4 cursor-pointer rounded-full bg-[#ff4500] px-4 py-2 text-sm font-semibold text-white hover:bg-[#d93900]"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </Shell>
    );
  }

  if (!data) return <Loading />;

  const won = revealed && data.chosen === data.correctIndex;
  const totalGuesses = (data.distribution ?? []).reduce((a, b) => a + b, 0);
  const author = data.source.author || 'a redditor';
  const share = [
    `Called It · ${data.date}`,
    won ? '🎯 called it' : '📉 missed it',
    `streak ${data.streak}`,
  ].join('\n');

  return (
    <Shell centered={!revealed}>
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-[#ff4500] text-white shadow-sm">
            <Arrow className="size-5" />
          </span>
          <div className="leading-tight">
            <h1 className="text-[17px] font-extrabold tracking-tight">
              Called It
            </h1>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              One real comment a day
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            {data.date}
          </span>
          {data.streak > 0 && (
            <span className="rounded-full bg-[#fff0e8] px-2 py-1 text-[11px] font-bold text-[#d93900] dark:bg-[#3a1a0c] dark:text-[#ff9166]">
              🔥 {data.streak}
            </span>
          )}
        </div>
      </header>

      {/* The comment, dressed as a comment: byline, community, body, and a link to the real thread. */}
      <section className="rounded-2xl border border-gray-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center gap-2">
          <span
            className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
            style={{ backgroundColor: tint(author) }}
          >
            {author.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate text-[12px] font-semibold text-gray-800 dark:text-gray-200">
            u/{author}
          </span>
          <span className="text-[11px] text-gray-400">·</span>
          <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            r/{data.source.subreddit}
          </span>
        </div>
        <p className="mt-2.5 text-[15px] leading-[1.55] whitespace-pre-line text-gray-900 dark:text-gray-100">
          {data.comment}
        </p>
        <button
          className="mt-2 flex w-full cursor-pointer items-center gap-1 text-left text-[11px] text-gray-500 hover:text-[#d93900] dark:text-gray-400 dark:hover:text-[#ff9166]"
          onClick={() => navigateTo(data.source.permalink)}
        >
          <span className="truncate">
            {data.truncated ? 'Read the rest' : 'See it in the thread'} —{' '}
            {data.source.postTitle}
          </span>
          <span className="shrink-0">↗</span>
        </button>
      </section>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between">
          <p className="text-[13px] font-semibold text-gray-800 dark:text-gray-200">
            How many upvotes did it get?
          </p>
          {!revealed && (
            <p className="text-[11px] text-gray-400 dark:text-gray-500">
              score frozen at midnight
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {data.bands.map((band, i) => {
            const isChosen = data.chosen === i;
            const isAnswer = revealed && data.correctIndex === i;
            const dimmed = revealed && !isAnswer && !isChosen;
            let cls =
              'border-gray-200 bg-white text-gray-800 hover:border-[#ff4500] hover:bg-[#fff7f3] dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:hover:border-[#ff4500] dark:hover:bg-[#2b1207]';
            if (isAnswer) {
              cls =
                'border-[#ff4500] bg-[#ff4500] text-white shadow-[0_3px_12px_rgba(255,69,0,0.35)]';
            } else if (isChosen) {
              // Outline only. A filled red block competed with the orange answer band for the eye,
              // and the wrong pick does not need to shout — the label already says whose it was.
              cls =
                'border-red-400 text-red-700 dark:border-red-500/70 dark:text-red-300';
            } else if (dimmed) {
              cls =
                'border-gray-200 bg-white text-gray-300 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-600';
            }
            return (
              <button
                key={i}
                disabled={revealed || busy}
                onClick={() => void guess(i)}
                className={`relative flex items-center justify-center gap-1.5 rounded-xl border-2 px-2 py-3.5 text-[15px] font-bold tabular-nums transition-all duration-150 ${
                  revealed
                    ? 'cursor-default'
                    : 'cursor-pointer active:scale-[0.97]'
                } ${cls}`}
              >
                <Arrow
                  className={`size-3.5 ${isAnswer ? 'text-white' : 'text-[#ff4500]'} ${
                    dimmed ? 'opacity-25' : ''
                  }`}
                />
                {bandLabel(band.lo, band.hi)}
                {isChosen && !isAnswer && (
                  <span className="absolute -top-2 right-1.5 rounded-full bg-red-500 px-1.5 py-[1px] text-[9px] font-bold tracking-wide text-white uppercase">
                    your call
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {!revealed && (
        <p className="mt-1 text-center text-[11px] leading-relaxed text-gray-400 dark:text-gray-500">
          Everyone plays the same number. New comment every day at 00:00 UTC.
        </p>
      )}

      {revealed && (
        <section className="flex flex-col gap-3">
          <div className="reveal-up rounded-2xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-900">
            <div className="flex items-center justify-between gap-2">
              <div className="pop flex items-baseline gap-1.5">
                <Arrow className="size-5 self-center text-[#ff4500]" />
                <span className="text-[38px] leading-none font-extrabold tracking-tight tabular-nums">
                  {fmt(shownScore)}
                </span>
                <span className="text-[12px] font-semibold text-gray-500 dark:text-gray-400">
                  upvotes
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  won
                    ? 'bg-green-600 text-white'
                    : 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                }`}
              >
                {won ? 'Called it' : 'Missed it'}
              </span>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-gray-600 dark:text-gray-300">
              {won
                ? `Your read was right.${data.streak > 1 ? ` ${data.streak} days running.` : ''}`
                : `The room went with ${bandLabel(
                    data.bands[data.correctIndex ?? 0]?.lo ?? 0,
                    data.bands[data.correctIndex ?? 0]?.hi ?? null
                  )}.`}{' '}
              Frozen when the puzzle was built, so everyone plays the same
              number.
            </p>
          </div>

          {/* A distribution of one is not a crowd: it renders as a lone 100% bar next to a 0% bar
              and reads as if everyone got it wrong. Below a handful of players the honest thing is
              to say the crowd has not formed yet. */}
          {totalGuesses >= 3 ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                Today’s calls · {totalGuesses}
              </p>
              {data.bands.map((band, i) => {
                const n = data.distribution?.[i] ?? 0;
                const pct = totalGuesses
                  ? Math.round((n / totalGuesses) * 100)
                  : 0;
                const isAnswer = data.correctIndex === i;
                return (
                  <div
                    key={i}
                    className="flex items-center gap-2 text-[11px] tabular-nums"
                  >
                    <span
                      className={`w-[74px] shrink-0 ${
                        isAnswer
                          ? 'font-bold text-[#d93900] dark:text-[#ff9166]'
                          : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      {bandLabel(band.lo, band.hi)}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                      <div
                        className={`bar-grow h-full rounded-full ${
                          isAnswer
                            ? 'bg-[#ff4500]'
                            : 'bg-gray-300 dark:bg-gray-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-9 text-right text-gray-400 dark:text-gray-500">
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-gray-200 px-3 py-2.5 text-center text-[11px] text-gray-500 dark:border-gray-800 dark:text-gray-400">
              The crowd’s calls appear here once a few more people play today.
            </p>
          )}

          {/* Posting the result is the point: a daily game lives in its comment section, and a
              clipboard copy asks the player to do the work Reddit is already good at. Copy stays
              as the fallback for anyone who does not want to comment. */}
          <div className="flex gap-2">
            <button
              className="flex-1 cursor-pointer rounded-xl bg-[#ff4500] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#d93900] active:scale-[0.99] disabled:opacity-70"
              disabled={posting || posted}
              onClick={() => void postResult()}
            >
              {posted
                ? 'Posted as a comment'
                : posting
                  ? 'Posting…'
                  : 'Post my result'}
            </button>
            <button
              className="cursor-pointer rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-500 active:scale-[0.99] dark:border-gray-700 dark:text-gray-200 dark:hover:border-gray-500"
              onClick={() => {
                void navigator.clipboard?.writeText(share).then(
                  () => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  },
                  () => setCopied(false)
                );
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          {shareError && (
            <p className="text-center text-[11px] text-red-600 dark:text-red-400">
              {shareError}
            </p>
          )}
          <p className="text-center text-[11px] text-gray-400 dark:text-gray-500">
            New comment every day at 00:00 UTC
          </p>
        </section>
      )}
    </Shell>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
