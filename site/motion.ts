/** The times and the easing the theme gives to motion (theme.css): what moves from code keeps the same rhythm. */
export type Time = "--stagger" | "--rise-time" | "--fill-time";
export type Ease = "--rise-ease";

const theme = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim();

let asked: MediaQueryList | undefined;
/** Whether the reader asked for less movement, read here only: nothing then moves on its own. Asked on first use, so
    that a module can be loaded where there is no browser (the tests). */
export function lessMotion(): MediaQueryList {
  asked ??= matchMedia("(prefers-reduced-motion: reduce)");
  return asked;
}

/** A time of the theme in milliseconds: 0 when the reader asked for less movement. */
export function timeOf(token: Time): number {
  const value = theme(token);
  const amount = Number.parseFloat(value) || 0;
  return value.endsWith("ms") ? amount : amount * 1000;
}

/** An easing of the theme, as the animations of code take it. */
export function easeOf(token: Ease): string {
  return theme(token) || "ease";
}
