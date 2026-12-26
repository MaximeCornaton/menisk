// What has become of the script of a page: its one state, said on `<html>` as `data-script`, which the stylesheet reads
// (base.css). A page that says nothing has met nobody who runs scripts: its words, written by the build
// (build/written.ts), are the page. Else its first line says the state, and says also when the page is shown at the
// latest: whatever becomes of its script, a page is hidden for LONGEST_HIDDEN and no more.
import { replaceOnce } from "./html.ts";
import { inPlace } from "./place.ts";

export type ScriptState =
  /** The page is not shown: its script is about to draw it for this reader. */
  | "coming"
  /** The page is drawn, and its controls answer. */
  | "ran"
  /** The page is shown as the build wrote it, without its controls: its script failed, or is late. */
  | "settled"
  /** The page is not shown: its script sends the reader to another one. */
  | "leaving";

/** The attribute of `<html>` that says the state. */
export const SCRIPT_STATE = "data-script";
/** How the tag of the script of a page begins, as a shell writes it. */
export const SCRIPT_TAG = '<script type="module"';

/**
 * The longest a page is not shown, in milliseconds from its first line: as long as browsers hide a text whose font is
 * not there yet (the block period of `font-display`). Past it, words to read are worth more than a page drawn once.
 */
export const LONGEST_HIDDEN = 3000;

const COMING: ScriptState = "coming";
const RAN: ScriptState = "ran";
const SETTLED: ScriptState = "settled";
const LEAVING: ScriptState = "leaving";

/**
 * `html` with the state of its script followed from its first line. The script holds back the first paint too: a
 * browser that knows `blocking` paints nothing until then, the others an empty page.
 */
export function followed(html: string): string {
  const root = "document.documentElement";
  const read = `${root}.getAttribute('${SCRIPT_STATE}')`;
  const set = (state: ScriptState) => `${root}.setAttribute('${SCRIPT_STATE}','${state}')`;
  // Shown at the section of its address, which a browser reaches only once the script has come.
  const inTheEnd = [
    `if(!['${COMING}','${LEAVING}'].includes(${read}))return`,
    set(SETTLED),
    "document.querySelector('script[blocking]')?.removeAttribute('blocking')",
    "document.getElementById(location.hash.slice(1))?.scrollIntoView({behavior:'instant'})",
  ].join(";");
  const first = `<script>${set(COMING)};setTimeout(()=>{${inTheEnd}},${LONGEST_HIDDEN})</script>`;
  // A script that has loaded and has not said that it ran has thrown: what follows it, whether it loaded or not.
  const after = `if(${read}==='${COMING}')${set(SETTLED)}`;
  return replaceOnce(
    replaceOnce(html, /<title/, `${first}<title`),
    new RegExp(SCRIPT_TAG),
    `${SCRIPT_TAG} blocking="render" onload="${after}" onerror="${after}"`,
  );
}

const state = () => document.documentElement.getAttribute(SCRIPT_STATE);
const say = (next: ScriptState): void => document.documentElement.setAttribute(SCRIPT_STATE, next);

/** Whether the script is late: its reader is already in the page as the build wrote it. What it draws takes its place
    there: nothing comes in again, and the script does not move the reader. */
export const isLate = (): boolean => state() === SETTLED;

/** Whether the page is drawn to its end, and answers. */
export const hasRan = (): boolean => state() === RAN;

/** The last act of the script of a page: everything is drawn, and the page may be shown. Said once, and never by a
    script that sends the reader away. The controls it shows push nothing away from who reads the page already. */
export function ran(): void {
  const before = state();
  if (before === RAN || before === LEAVING)
    throw new Error(`a script does not say "${RAN}" after "${before}"`);
  if (before === SETTLED) inPlace(() => say(RAN));
  else say(RAN);
}

/** Sends the reader to `address` in place of this page, which is not shown on the way unless it already is. */
export function leave(address: string): void {
  if (state() === COMING) say(LEAVING);
  location.replace(address);
}
