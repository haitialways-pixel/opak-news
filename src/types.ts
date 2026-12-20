export type Lang = "ht" | "fr";

export type TopicId =
  | "politics"
  | "economy"
  | "society"
  | "justice"
  | "security"
  | "tech"
  | "sports"
  | "moise-trials"
  | "governance"
  | "gossip";

export interface LocalizedText {
  /** Haitian Creole text. Optional since Dec 20, 2026 (Creole side hidden); falls back to French when missing. */
  ht?: string;
  fr: string;
}

/** Text in the requested language, falling back to French (then Creole) when that language is missing. */
export function localized(text: LocalizedText | undefined, lang: Lang): string {
  if (!text) return "";
  return (lang === "ht" ? text.ht : text.fr) || text.fr || text.ht || "";
}

export interface Story {
  id: string;
  /** Lead stories appear in Need to Know; others in In the Know. */
  tier: "need-to-know" | "quick-hit";
  topic: TopicId;
  headline: LocalizedText;
  /** Optional byline shown under the headline on the story page. */
  author?: LocalizedText;
  /** Short blurb / teaser on the feed. */
  brief: LocalizedText;
  /** Optional explicit card teaser (1-2 sentences). Cards never show more than this. */
  teaser?: LocalizedText;
  /** Optional full article body (story page only). */
  body?: LocalizedText;
  /** Optional source credit shown under the brief. */
  sources?: string[];
  /** ISO date YYYY-MM-DD */
  publishedAt: string;
  /**
   * Exact publish time, ISO with Haiti offset, e.g. "2026-10-29T08:01:49-04:00".
   * Always set this when adding a story: the blue Nouveau/Nouvo badge shows
   * for 24h after it. If missing, the badge ends at the end of publishedAt's day.
   */
  publishedTime?: string;
  /** Manual editorial push (future: user-submitted). */
  isManual?: boolean;
  /** Sample / placeholder content flag. */
  isSample?: boolean;
  /** Breaking news badge (label always BREAKING). */
  isBreaking?: boolean;
  /** Hours the BREAKING badge stays after publishedTime (updates bump publishedTime): 6 one-off (default), 12 developing, 24 major ongoing. */
  breakingHours?: 6 | 12 | 24;
  /** URGENT / IJAN badge; no expiry unless urgentHours is set (counted from publishedTime). */
  isUrgent?: boolean;
  /** Internal "read more" line shown after the body, per language. */
  readMoreLink?: { fr: { before: string; link: string; after: string; href: string }; ht?: { before: string; link: string; after: string; href: string } };
  /** Follow-up piece: shows the SUIVI / SWIVI badge (no expiry, not BREAKING). */
  isFollowUp?: boolean;
  /** Manual early archive. Stories also leave the front and section lists automatically 7 days after publishedTime (opinions and pins included). Still listed on /archives and reachable at the story URL. */
  archived?: boolean;
  /** Unused for front-page placement: news stories are not held at the top. The newest BAJ opinion is selected in code. */
  pinned?: boolean;
  /** Quiet item: no NOUVEAU badge (and so no promo banner). */
  quiet?: boolean;
  /** Opinion piece: filed under its subject section, shown with an Opinion / Opinyon badge. */
  isOpinion?: boolean;
  urgentHours?: number;
  /** Optional source links shown on the story page. */
  sourceLinks?: { name: string; url: string }[];
  /** Optional verbatim quote shown as a block quote (not translated). */
  quote?: { text: string; author: string; lang?: string };
  /** Optional audio player under the video. */
  audio?: { src: string; label: string };
  /** Optional inline video on the story page. */
  video?: { src: string; poster?: string; credit: string; url: string };
  /** Optional photo on the story page. */
  photo?: { src: string; alt: string; credit: string; url: string };
}

export interface TopicMeta {
  id: TopicId;
  /** URL slug per language, e.g. fr: "securite", ht: "sekirite". */
  slug: LocalizedText;
  label: LocalizedText;
}
