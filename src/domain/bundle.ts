/**
 * The application bundle a program file is part of, and the name a person knows it by: the outermost one, since an
 * application holds others. Undefined for a file of none.
 */
export function bundleOf(file: string): { path: string; name: string } | undefined {
  const [, path, name] = /^(.*?\/([^/]+)\.app)\/Contents\//s.exec(file) ?? [];
  return path === undefined || name === undefined ? undefined : { path, name };
}
