/** How a system writes and compares paths: Windows takes both separators and does not tell A from a. */
const comparable = (path: string, windows: boolean): string => {
  const text = windows ? path.replaceAll("\\", "/").toLowerCase() : path;
  return text.length > 1 ? text.replace(/\/+$/, "") : text;
};

/** The folder without the separators that end it: what is cut off a path to leave what is below. */
const trimmed = (folder: string): string =>
  folder.length > 1 ? folder.replace(/[\\/]+$/, "") : folder;

/**
 * The part of `path` below `folder`, from its separator on ("\.config" for a profile), or undefined when it is
 * not below it. One rule for every place that tells a path as `~` or `%USERPROFILE%`: a folder boundary (`C:\Users\a`
 * is not above `C:\Users\ab`), and on Windows either separator and either case.
 */
export function below(path: string, folder: string, windows: boolean): string | undefined {
  const [whole, parent] = [comparable(path, windows), comparable(folder, windows)];
  if (whole === parent) return "";
  return whole.startsWith(`${parent}/`) ? path.slice(trimmed(folder).length) : undefined;
}
