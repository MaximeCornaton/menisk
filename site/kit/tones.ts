// The tones of a remark (docs.css, `.callout`): their names in each language are in build/spoken.ts.
export const TONES = ["note", "tip", "important", "warning"] as const;
export type Tone = (typeof TONES)[number];
