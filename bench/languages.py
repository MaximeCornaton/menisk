"""How much memory the heavy commands of other languages take: one command of projects.json per job.

languages.py matrix            the jobs, for the workflow (ONLY: regex of project/command; RUNS: "1 2 3")
languages.py measure OUT       the job named by PROJECT, COMMAND, CORES and RUN; it always exits 0
languages.py report FOLDER     the table of the results found under FOLDER
"""

import json
import os
import re
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path

SPEC = json.loads((Path(__file__).parent / "projects.json").read_text())

SAMPLE_EVERY_S = 0.2
# Under the 30 minutes of the job, so that a long command is written down instead of cancelling the job.
BUDGET_S = 27 * 60
LOG_TAIL = 3000
TOP_PROCESSES = 5
BYTES_PER_MB = 1024**2
KB_PER_MB = 1024
MB_PER_GB = 1024
US_PER_S = 1_000_000
HALF = "half"
# The two measures of a job, and what a command that did not reach its end says instead of an exit code.
STEPS = ("first", "second")
CUT = "timeout"
ALL = "all"
CGROUP_ROOT = Path("/sys/fs/cgroup")


class Cgroup:
    """The process family of one job: what joins it stays in it, a daemon that leaves its parent included."""

    def __init__(self, name):
        self.path = CGROUP_ROOT / name
        sudo("mkdir", "-p", str(self.path))

    def joining(self, argv):
        """The command line that enters the group, then becomes `argv`."""
        enter = f'echo $$ | sudo -n tee {self.path}/cgroup.procs >/dev/null && exec "$@"'
        return ["sh", "-c", enter, "sh", *argv]

    def pids(self):
        return [int(pid) for pid in (self.path / "cgroup.procs").read_text().split()]

    def cpu_seconds(self):
        return self._stat("cpu.stat")["usage_usec"] / US_PER_S

    def anonymous_mb(self):
        stat = self._stat("memory.stat")
        return (stat["anon"] + stat["shmem"]) / BYTES_PER_MB

    def kill(self):
        sudo("tee", str(self.path / "cgroup.kill"), input="1")

    def _stat(self, file):
        lines = (self.path / file).read_text().splitlines()
        return {name: int(value) for name, value in (line.split() for line in lines)}


def sudo(*argv, **options):
    subprocess.run(["sudo", "-n", *argv], check=True, stdout=subprocess.DEVNULL, text=True, **options)


def pss_mb(pid):
    text = Path(f"/proc/{pid}/smaps_rollup").read_text()
    return int(re.search(r"^Pss:\s+(\d+)", text, re.M).group(1)) / KB_PER_MB


class Sampler(threading.Thread):
    """Watches a group until stopped, and keeps its highest instant."""

    def __init__(self, group):
        super().__init__(daemon=True)
        self.group = group
        self.stopped = threading.Event()
        self.peak_mb = 0.0
        self.anon_peak_mb = 0.0
        self.top = []
        self.samples = 0
        self.unreadable = set()

    def run(self):
        while not self.stopped.is_set():
            self._look()
            self.stopped.wait(SAMPLE_EVERY_S)

    def _look(self):
        held = []
        for pid in self.group.pids():
            try:
                name = Path(f"/proc/{pid}/comm").read_text().strip()
                held.append((pss_mb(pid), name))
            except PermissionError:
                self.unreadable.add(name)
            except (FileNotFoundError, ProcessLookupError, AttributeError):
                pass  # it ended between the list and the reading
        total = sum(mb for mb, _ in held)
        self.samples += 1
        self.anon_peak_mb = max(self.anon_peak_mb, self.group.anonymous_mb())
        if total > self.peak_mb:
            self.peak_mb = total
            largest = sorted(held, reverse=True)[:TOP_PROCESSES]
            self.top = [[name, round(mb)] for mb, name in largest]

    def stop(self):
        self.stopped.set()
        self.join()


class Job:
    """One command of one project: fetched, prepared, then measured on a clean build and after one changed file."""

    def __init__(self, project, command, cores):
        self.project = project
        self.command = command
        self.cores = cores
        self.ecosystem = SPEC["ecosystems"][project["ecosystem"]]
        self.folder = Path.home() / "measured" / project["name"]
        self.log = Path.home() / "measured.log"
        self.deadline = time.monotonic() + BUDGET_S
        for name, value in self.ecosystem.get("env", {}).items():
            os.environ[name] = os.path.expandvars(value)

    def left(self):
        return max(1.0, self.deadline - time.monotonic())

    def shell(self, line):
        with self.log.open("a") as log:
            log.write(f"\n$ {line}\n")
            log.flush()
            subprocess.run(
                ["bash", "-c", line], cwd=self.folder, check=True, timeout=self.left(),
                stdout=log, stderr=subprocess.STDOUT,
            )

    def fetch(self):
        self.folder.mkdir(parents=True)
        url = f"https://github.com/{self.project['repo']}.git"
        self.shell(f"git init -q . && git fetch -q --depth 1 {url} {self.project['sha']}")
        self.shell("git checkout -q FETCH_HEAD")

    def prepare(self):
        for line in self.ecosystem["prepare"] + self.project.get("prepare", []):
            self.shell(line)

    def lines(self):
        listed = subprocess.run(
            ["git", "ls-files", "-z"], cwd=self.folder, capture_output=True, check=True
        ).stdout.decode().split("\0")
        sources = tuple(self.ecosystem["sources"])
        files = (self.folder / name for name in listed if name.endswith(sources))
        return sum(file.read_bytes().count(b"\n") for file in files if file.is_file())

    def versions(self):
        found = subprocess.run(
            ["bash", "-c", self.ecosystem["versions"]], cwd=self.folder, timeout=self.left(),
            capture_output=True, text=True,
        )
        return (found.stdout + found.stderr).strip()

    def change_one_file(self):
        with (self.folder / self.project["touch"]).open("a") as file:
            file.write(f"\n{self.ecosystem['comment']} changed by the bench\n")

    def measure(self, group):
        argv = ["bash", "-c", self.command["run"]]
        if self.cores == HALF:
            chosen = sorted(os.sched_getaffinity(0))[: os.cpu_count() // 2]
            argv = ["taskset", "-c", ",".join(map(str, chosen)), *argv]
        sampler = Sampler(group)
        cpu = group.cpu_seconds()
        with self.log.open("a") as log:
            log.write(f"\n$ {self.command['run']}  (measured)\n")
            log.flush()
            sampler.start()
            start = time.monotonic()
            process = subprocess.Popen(
                group.joining(argv), cwd=self.folder, stdin=subprocess.DEVNULL,
                stdout=log, stderr=subprocess.STDOUT,
            )
            try:
                code = process.wait(timeout=self.left())
            except subprocess.TimeoutExpired:
                group.kill()
                process.wait()
                code = CUT
            wall = time.monotonic() - start
            sampler.stop()
        return {
            "exit": code,
            "peak_mb": round(sampler.peak_mb),
            "anon_peak_mb": round(sampler.anon_peak_mb),
            "wall_s": round(wall, 1),
            "cpu_s": round(group.cpu_seconds() - cpu, 1),
            "samples": sampler.samples,
            "unreadable": sorted(sampler.unreadable),
            "top": sampler.top,
        }


def memory_gb():
    text = Path("/proc/meminfo").read_text()
    return round(int(re.search(r"MemTotal:\s+(\d+)", text).group(1)) / KB_PER_MB / MB_PER_GB, 1)


def find(project_name, command_id):
    project = next(p for p in SPEC["projects"] if p["name"] == project_name)
    return project, next(c for c in project["commands"] if c["id"] == command_id)


def measure(out):
    project, command = find(os.environ["PROJECT"], os.environ["COMMAND"])
    cores = os.environ["CORES"]
    job = Job(project, command, cores)
    result = {
        "project": project["name"], "repo": project["repo"], "sha": project["sha"],
        "size": project["size"], "ecosystem": project["ecosystem"],
        "command": command["id"], "line": command["run"], "cores": cores,
        "run": int(os.environ["RUN"]), "run_id": os.environ.get("GITHUB_RUN_ID"),
        "machine_cores": os.cpu_count(), "machine_gb": memory_gb(), "step": "fetch",
    }
    group = None
    try:
        job.fetch()
        result["step"] = "prepare"
        job.prepare()
        result["lines"] = job.lines()
        result["versions"] = job.versions()
        result["step"] = "measure"
        group = Cgroup(f"bench-{os.getpid()}")
        result["first"] = job.measure(group)
        if not command.get("once"):
            job.change_one_file()
            result["second"] = job.measure(group)
        result["step"] = "done"
    except Exception as error:  # any failure is a result: the job stays green
        result["error"] = f"{type(error).__name__}: {error}"
    finally:
        if group:
            group.kill()
    failed = "error" in result or any(result[n]["exit"] != 0 for n in STEPS if n in result)
    if failed and job.log.exists():
        result["log_tail"] = job.log.read_text(errors="replace")[-LOG_TAIL:]
    Path(out).mkdir(parents=True, exist_ok=True)
    name = f"{project['name']}--{command['id']}--{cores}--{result['run']}.json"
    (Path(out) / name).write_text(json.dumps(result, indent=1))
    print(json.dumps(result, indent=1))


def matrix():
    only = re.compile(os.environ.get("ONLY") or "")
    jobs = [
        {"project": p["name"], "command": c["id"], "cores": cores, "run": int(run)}
        for run in os.environ["RUNS"].split()
        for p in SPEC["projects"]
        for c in p["commands"]
        for cores in ([ALL, HALF] if c.get("half") else [ALL])
        if only.search(f"{p['name']}/{c['id']}")
    ]
    print(f"include={json.dumps(jobs)}")


def middle(values, digits=0):
    """Median and range of the values of the runs."""
    if not values:
        return "-", "-"
    say = lambda value: f"{value:.{digits}f}"
    return say(statistics.median(values)), f"{say(min(values))} to {say(max(values))}"


def ended(runs, step):
    """The measures of one step of the runs whose command reached its end, whatever it found there."""
    return [r[step] for r in runs if step in r and r[step]["exit"] != CUT]


def report(folder):
    results = [json.loads(path.read_text()) for path in sorted(Path(folder).rglob("*.json"))]
    groups = {}
    for result in results:
        key = (result["project"], result["command"], result["cores"])
        groups.setdefault(key, []).append(result)
    order = [
        (p["name"], c["id"], cores)
        for p in SPEC["projects"]
        for c in p["commands"]
        for cores in (ALL, HALF)
    ]
    heads = [
        "tool", "project", "size, lines", "command", "cores", "peak GB", "range", "time s", "CPU s",
        "second peak GB", "second range", "second s", "exit", "runs",
    ]
    print(f"| {' | '.join(heads)} |")
    print("|---" * len(heads) + "|")
    for key in (k for k in order if k in groups):
        runs = groups[key]
        head = runs[0]
        cores = head["machine_cores"] // 2 if key[2] == HALF else head["machine_cores"]
        first, second = ended(runs, "first"), ended(runs, "second")
        peak, spread = middle([m["peak_mb"] / MB_PER_GB for m in first], 2)
        again, again_spread = middle([m["peak_mb"] / MB_PER_GB for m in second], 2)
        cells = [
            head["ecosystem"], key[0], f"{head['size']}, {max(r.get('lines', 0) for r in runs)}",
            f"`{head['line']}`", cores, peak, spread,
            middle([m["wall_s"] for m in first])[0], middle([m["cpu_s"] for m in first])[0],
            again, again_spread, middle([m["wall_s"] for m in second])[0],
            " ".join(sorted({str(m["exit"]) for m in first})), f"{len(first)}/{len(runs)}",
        ]
        print(f"| {' | '.join(str(cell).replace('|', '/') for cell in cells)} |")


if __name__ == "__main__":
    {"matrix": matrix, "measure": measure, "report": report}[sys.argv[1]](*sys.argv[2:])
