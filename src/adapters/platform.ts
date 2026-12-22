/** The one place that reads which system this is: the modules that choose their own (`system`, `awake`) ask it. */
export const onLinux = process.platform === "linux";
