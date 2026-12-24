// An invented job with a known shape, for the benchmark: job <peak MiB> <million rounds> <threads>
// It holds BASE_SHARE of its peak, then all of it for PEAK_PART of its work, then BASE_SHARE again. Every page is
// written with data that does not compress, and swept again and again, so that a page that was swapped out has to
// come back. The work is a fixed count: a machine that is crowded or swaps makes the job last longer.
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <unistd.h>

#define MIB ((size_t)1 << 20)
#define CHUNK (16 * MIB)
#define BASE_SHARE 0.4
#define PEAK_PART 0.25
#define SWEEPS_PER_PHASE 4
#define MOST_THREADS 16

static uint64_t mix(uint64_t x) {
  x ^= x << 13;
  x ^= x >> 7;
  x ^= x << 17;
  return x;
}

static void *compute(void *rounds) {
  uint64_t x = 0x9e3779b97f4a7c15ULL;
  for (uint64_t n = *(uint64_t *)rounds; n > 0; n--) x = mix(x);
  if (x == 0) puts("");
  return NULL;
}

static void work(uint64_t rounds, int threads) {
  pthread_t others[MOST_THREADS];
  uint64_t each = rounds / (uint64_t)threads;
  for (int i = 1; i < threads; i++) {
    if (pthread_create(&others[i], NULL, compute, &each) != 0) exit(1);
  }
  compute(&each);
  for (int i = 1; i < threads; i++) pthread_join(others[i], NULL);
}

static char **chunks;
static size_t held;

static void hold(size_t wanted) {
  static uint64_t seed = 1;
  while (held < wanted) {
    char *chunk = mmap(NULL, CHUNK, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (chunk == MAP_FAILED) exit(1);
    for (uint64_t *word = (uint64_t *)chunk; word < (uint64_t *)(chunk + CHUNK); word++) {
      *word = seed = mix(seed);
    }
    chunks[held++] = chunk;
  }
  while (held > wanted) munmap(chunks[--held], CHUNK);
}

static void phase(double peak_chunks, double share, uint64_t rounds, int threads) {
  size_t wanted = (size_t)(peak_chunks * share);
  hold(wanted > 0 ? wanted : 1);
  size_t page = (size_t)sysconf(_SC_PAGESIZE);
  for (int sweep = 0; sweep < SWEEPS_PER_PHASE; sweep++) {
    for (size_t i = 0; i < held; i++) {
      for (size_t at = 0; at < CHUNK; at += page) chunks[i][at]++;
    }
    work(rounds / SWEEPS_PER_PHASE, threads);
  }
}

// The kernel takes these jobs first when memory runs out, never the runner that measures them.
static void offer_to_the_kernel(void) {
  FILE *score = fopen("/proc/self/oom_score_adj", "w");
  if (!score) return;
  fputs("1000", score);
  fclose(score);
}

int main(int argc, char **argv) {
  if (argc != 4) return 2;
  double peak_chunks = atof(argv[1]) * (double)MIB / (double)CHUNK;
  uint64_t rounds = (uint64_t)(atof(argv[2]) * 1e6);
  int threads = atoi(argv[3]);
  if (threads < 1 || threads > MOST_THREADS) return 2;
  offer_to_the_kernel();
  chunks = calloc((size_t)peak_chunks + 1, sizeof *chunks);
  if (!chunks) return 1;
  uint64_t side = (uint64_t)((double)rounds * (1 - PEAK_PART) / 2);
  phase(peak_chunks, BASE_SHARE, side, threads);
  phase(peak_chunks, 1, rounds - 2 * side, threads);
  phase(peak_chunks, BASE_SHARE, side, threads);
  return 0;
}
