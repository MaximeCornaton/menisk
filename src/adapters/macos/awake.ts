/** `-i` only: idle sleep. Never `-s`, which resists the lid on a charger. `-w` ends it with the pid. */
export const holdAwake = (pid: number): string[] => ["caffeinate", "-i", "-w", String(pid)];
