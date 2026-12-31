// The lines that judge the measure of the slowdown, written on 31 December 2026 before any run, never changed after one.
// The analysis that reads runs.jsonl and applies them is still to be written here.
//
// Times slower: wall time of a run over the geometric mean of the two runs alone of the same command in the same job;
// for k copies, the median of the k. A run given up counts as at least its limit. A command whose two runs alone differ
// by more than 25 % is told so. Every figure is a median over the rounds, with its lowest and highest.
// GB wanted: what the machine holds at rest, plus the GiB the neighbour holds, plus k times the peak of the command
// alone; over the 7 GiB of the machine. Bins: up to 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, and above. Two curves: memory alone
// (the neighbour) and both (the copies).
// Memory costs little: at 1.5 or less, the median of memory alone is at most 1.25 times. The bend is the first bin whose
// median is 1.25 or more and stays so above. Memory costs much: a bin at 2 or less with a median of 2 or more.
// Throughput: k copies give k times alone over the time until all k are done. One more command pays when that is at
// least 5 % more than with one fewer in 5 rounds of 6, loses when 5 % less in 5 of 6, else is not shown.
// Replay of the real days with the measured curve: a plain limit of N heavy commands does as well as Menisk when its
// total delay is at most 1.10 times Menisk's, both with recorded arrivals and with each command waiting for the last.
// Menisk wins when the delay of every limit (2, 3, 4) is at least 1.25 times its own in both. Else not shown.
