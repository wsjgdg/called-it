import { reddit } from '@devvit/web/server';

/**
 * The post the game lives in.
 *
 * The title is the first thing a judge reads, so it is the game's one-line pitch rather than the
 * app's slug — the template default (`precedent-daily`) reads like an unfinished project.
 */
export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'Called It — how many upvotes did this comment get?',
  });
};
