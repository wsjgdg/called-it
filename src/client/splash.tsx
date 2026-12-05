import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

/** Reddit's vote arrow, the same mark the game uses. */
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

/**
 * The inline view — what a reader sees in the feed before they have committed to anything.
 *
 * It is deliberately short: the Snoo is small, there are no footer links, and the button sits high
 * enough to clear the fold in a feed-sized iframe. The only job here is to earn the tap.
 */
export const Splash = () => {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-3 bg-white px-5 py-5 text-center dark:bg-gray-950">
      <img className="h-24 w-auto object-contain" src="/snoo.png" alt="" />

      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-md bg-[#ff4500] text-white">
          <Arrow className="size-3.5" />
        </span>
        <h1 className="text-[22px] font-extrabold tracking-tight text-gray-900 dark:text-white">
          Called It
        </h1>
      </div>

      <p className="max-w-[300px] text-[13px] leading-relaxed text-gray-600 dark:text-gray-300">
        One real comment a day. Call how many upvotes it got — no writing, no
        luck, just your read on the room.
      </p>

      <button
        className="mt-1 h-10 cursor-pointer rounded-full bg-[#ff4500] px-5 text-[14px] font-bold text-white transition-colors hover:bg-[#d93900] active:scale-[0.98]"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        Play today’s comment
      </button>

      <p className="text-[11px] text-gray-400 dark:text-gray-500">
        New comment every day at 00:00 UTC
      </p>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
