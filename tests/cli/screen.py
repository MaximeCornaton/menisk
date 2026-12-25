"""Runs a command on a pseudo-terminal of a given size, as a person's own terminal would.

Usage: screen.py OUTCOME [--hangup | --stall SECONDS | --full] ROWS COLUMNS program [argument...]

How the program ended is written to the file OUTCOME by a small shell around it, once it ends: whether it put the
terminal settings back (`modes=restored` or `modes=changed`, which the shell reads by `screen.py --modes`), what they
were before it (`settings=...`) and its status (`exit=N`, 128 + n for a signal). It is a file because a terminal that
takes no output could not carry it, and it appears whole: that it is there says the program has ended. This runner
prints the file when it ends.

With --hangup, the terminal is closed as soon as the program has written something, as when a window is closed
or a remote session drops, and this runner ends at once, after saying which process the program is (`program=PID`).
It says nothing of how the program ended: the file tells.

With --stall SECONDS, the terminal stops taking output once the program has taken it (its modes are raw): its buffer
is filled, as when a terminal stops taking output (a frozen window, a suspended multiplexer) while it stays open, so
that what the program writes then waits, its error output included. This runner says `program=PID` once it is, and
then reads nothing for SECONDS (0 is for ever: it waits until the program has ended). What is typed reaches the
program all the while, as it does on a terminal that is full. After SECONDS it reads as a terminal does.

With --full, the terminal is full before the program starts, and nothing is ever read: `--stall 0`, from the start.

Which process the program is, is written by the program's own process before it becomes the program, to OUTCOME.pid.

The program is left to init, so that no coding agent is among its ancestors even when the tests themselves run
under one. The first line of the output is the pid of its shell. What this program reads on its input is typed on
the terminal: Ctrl-C is the byte 3.
"""
import fcntl
import hashlib
import os
import pty
import select
import struct
import sys
import termios
import time

# A terminal is full when the bytes it holds are the same this many times in a row, this many seconds apart.
STEADY_SAMPLES = 5
SAMPLE_PAUSE = 0.05
# What the terminal is filled with, in turn: large pieces, then single bytes. Linux keeps small buffers it has used, and
# gives them to small writes even when it refuses a large one.
PIECES = (4096, 1)
# Where the local modes are in what tcgetattr gives.
LFLAG = 3
# Enough of a digest to tell two settings apart.
SHORT = 12


def settings():
    """The settings of the terminal on the input, without what the system says of itself there.

    PENDIN is no setting: macOS raises it as line mode comes back, and lowers it at the next key or the next read.
    """
    modes = termios.tcgetattr(0)
    modes[LFLAG] &= ~termios.PENDIN
    return modes


if sys.argv[1] == "--modes":
    # Short, whatever they are: this is read on a narrow terminal too, and only ever compared.
    print(hashlib.sha256(repr(settings()).encode()).hexdigest()[:SHORT])
    sys.exit()
outcome = sys.argv[1]
hangup = sys.argv[2] == "--hangup"
full = sys.argv[2] == "--full"
stall = 0.0 if full else float(sys.argv[3]) if sys.argv[2] == "--stall" else None
rows, columns, *program = sys.argv[3 if hangup or full else 4 if stall is not None else 2 :]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", int(rows), int(columns), 0, 0))
reader, writer = os.pipe()


def fill():
    """Fills what the terminal holds, so that nothing more goes in until it is read.

    Through a description of its own: the program's must stay as it is.
    It is full once what the terminal holds stops growing while its writes are refused: a kernel moves what it holds
    along after a refusal, so that a refusal alone does not say it.
    """
    filler = os.open(os.ttyname(slave), os.O_WRONLY | os.O_NONBLOCK | os.O_NOCTTY)
    steady = 0
    held = -1
    while steady < STEADY_SAMPLES:
        for size in PIECES:
            try:
                while True:
                    os.write(filler, b"." * size)
                    steady = 0
            except BlockingIOError:
                pass
        now = struct.unpack("i", fcntl.ioctl(master, termios.FIONREAD, struct.pack("i", 0)))[0]
        steady = steady + 1 if now == held else 0
        held = now
        time.sleep(SAMPLE_PAUSE)
    os.close(filler)


def program_pid():
    """Which process the program is, once it has said so."""
    while True:
        try:
            with open(f"{outcome}.pid") as said:
                pid = said.read()
            if pid.endswith("\n"):
                return pid.strip()
        except FileNotFoundError:
            pass
        time.sleep(SAMPLE_PAUSE)


def wait_for_raw():
    """Waits until the program has taken the terminal, which its modes say even when it is full, or has ended."""
    while termios.tcgetattr(slave)[LFLAG] & termios.ICANON and not os.path.exists(outcome):
        time.sleep(SAMPLE_PAUSE)


if full:
    fill()
if os.fork() == 0:
    if os.fork() == 0:
        # The grandchild: its parent leaves at once and init takes it. It only then takes the terminal, as a new
        # session, so that nothing hangs up when its first parent ends.
        os.close(master)
        os.close(reader)
        os.login_tty(slave)
        script = (
            'trap : INT; outcome=$1; python=$2; runner=$3; shift 3; before=$("$python" -I "$runner" --modes); '
            """sh -c 'echo $$ > "$0.pid"; exec "$@"' "$outcome" "$@"; code=$?; """
            'after=$("$python" -I "$runner" --modes); '
            '{ if [ -n "$before" ] && [ "$before" = "$after" ]; then echo modes=restored; else echo modes=changed; fi; '
            'printf "settings=%s\\n" "$before"; '
            'echo exit=$code; } > "$outcome.part"; mv "$outcome.part" "$outcome"'
        )
        os.write(writer, f"{os.getpid()}\n".encode())
        os.close(writer)
        os.execvp("sh", ["sh", "-c", script, "sh", outcome, sys.executable, __file__, *program])
    os._exit(0)

if stall is None:
    os.close(slave)
os.close(writer)
os.wait()
shell = os.read(reader, 64).decode()
sys.stdout.write(shell)
sys.stdout.flush()
filled = None
if stall is not None:
    wait_for_raw()
    # Again when it was full from the start: raw modes may leave room where the ones before had none.
    fill()
    os.close(slave)
    print(f"program={program_pid()}", flush=True)
    filled = time.monotonic()
typing = True
while True:
    reading = filled is None or (stall > 0 and time.monotonic() - filled >= stall)
    if not reading and stall == 0 and os.path.exists(outcome):
        break
    ready, _, _ = select.select(([master] if reading else []) + ([0] if typing else []), [], [], 0.2)
    if master in ready:
        try:
            data = os.read(master, 65536)
        except OSError:
            data = b""
        if not data:
            break
        os.write(1, data)
        if hangup:
            print(f"program={program_pid()}", flush=True)
            os.close(master)
            sys.exit(0)
    if 0 in ready:
        data = os.read(0, 4096)
        if data:
            os.write(master, data)
        else:
            typing = False
for _ in range(100):
    if os.path.exists(outcome):
        break
    time.sleep(0.1)
if os.path.exists(outcome):
    sys.stdout.write(open(outcome).read())
