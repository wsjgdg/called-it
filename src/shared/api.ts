// The contract between the Hono server and the React client.
//
// The answer is not in the payload until the player has guessed: `correctIndex` and `actualScore`
// are null on the first call and only filled once a guess is on record. That is why this is a shared
// type rather than two ad-hoc shapes — it makes "did we leak the answer" a type-level question
// instead of a code-review one.

export type Band = {
  lo: number;
  /** `null` means "and above". */
  hi: number | null;
};

export type DailySource = {
  subreddit: string;
  /** Author of the comment, not of the post — the card is a comment, so the byline is theirs. */
  author: string;
  postTitle: string;
  permalink: string;
};

export type DailyState = {
  type: 'daily';
  /** UTC date, YYYY-MM-DD. The puzzle is frozen per date. */
  date: string;
  comment: string;
  truncated: boolean;
  bands: Band[];
  source: DailySource;
  streak: number;
  alreadyGuessed: boolean;
  chosen: number | null;
  correctIndex: number | null;
  actualScore: number | null;
  /** Guesses per band, today, everyone. Only after the player has guessed. */
  distribution: number[] | null;
  /** Whether this player has already posted their result as a comment. */
  shared: boolean;
};

export type GuessRequest = {
  index: number;
};

export type ErrorResponse = {
  status: 'error';
  message: string;
};
