// What has become of the script of a page: its one state, said on `<html>` as `data-script`, which the stylesheet reads
// (base.css). A page that says nothing has met nobody who runs scripts: its words, written by the build
// (build/written.ts), are the page. Else the state is said by the first line that runs, so that the page is hidden only
// by what can show it again.
import { replaceOnce } from "./html.ts";

export type ScriptState =
  /** The page is not shown: its script is about to draw it for this reader. */
  | "coming"
  /** The page is drawn, and its controls answer. */
  | "ran"
  /** The script did not come, or stopped on the way: the page is shown as it is, without its controls. */
  | "failed"
  /** The page is not shown: its script sends the reader to another one. */
  | "leaving";

/** The attribute of `<html>` that says the state. */
export const SCRIPT_STATE = "data-script";
const COMING: ScriptState = "coming";
const FAILED: ScriptState = "failed";
/** A script that has loaded and has not said that it ran has thrown: what follows it, whether it loaded or not. */
const SETTLED = `const page=document.documentElement;if(page.getAttribute('${SCRIPT_STATE}')==='${COMING}')page.setAttribute('${SCRIPT_STATE}','${FAILED}')`;
const MODULE = '<script type="module"';

/**
 * `html` with the state of its script followed from its first line. The script holds back the first paint too: a
 * browser that knows `blocking` paints nothing until then, the others an empty page.
 */
export const followed = (html: string): string =>
  replaceOnce(
    replaceOnce(
      html,
      /<title/,
      `<script>document.documentElement.setAttribute('${SCRIPT_STATE}','${COMING}')</script><title`,
    ),
    new RegExp(MODULE),
    `${MODULE} blocking="render" onload="${SETTLED}" onerror="${SETTLED}"`,
  );

const say = (state: ScriptState): void =>
  document.documentElement.setAttribute(SCRIPT_STATE, state);

/** The last act of the script of a page: everything is drawn, and the page may be shown. */
export const ran = (): void => say("ran");

/** Sends the reader to `address` in place of this page, which is not shown on the way. */
export function leave(address: string): void {
  say("leaving");
  location.replace(address);
}
