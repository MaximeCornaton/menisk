// The tones of a remark (docs.css, `.callout`): read by the build and by the pages.
export const TONES = ["note", "tip", "important", "warning"] as const;
export type Tone = (typeof TONES)[number];
