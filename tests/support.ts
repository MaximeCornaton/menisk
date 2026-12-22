/** The item of a list at an index: a test that reads past its end is wrong, and says so, where a cast would not. */
export function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`there is no item ${index} in a list of ${list.length}`);
  return item;
}
