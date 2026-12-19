"""Runs a command on a pseudo-terminal of a given size, as a person's own terminal would.

Usage: screen.py [--hangup | --stall] ROWS COLUMNS program [argument...]

With --hangup, the terminal is closed as soon as the program has written something, as when a window is closed
or a remote session drops, and this runner ends at once, after saying which process the program is (`program=PID`). It says nothing of how
the program ended.

With --stall, nothing is ever read from the terminal, as when a terminal stops taking output (a frozen window, a
suspended multiplexer) while it stays open: this runner says `program=PID` after a second, then waits until the
program has ended and says nothing of how it ended.

The program is left to init, so that no coding agent is among its ancestors even when the tests themselves run
under one. A small shell around it tells, once it ends, whether it put the terminal settings back (`modes=restored`
or `modes=changed`) and its status (`exit=N`, 128 + n for a signal). The first line of the output is the pid of
that shell. What this program reads on its input is typed on the terminal: Ctrl-C is the byte 3.
"""
import fcntl
import os
import pty
import select
import struct
import subprocess
import sys
import termios

hangup = sys.argv[1] == "--hangup"
stall = sys.argv[1] == "--stall"
rows, columns, *program = sys.argv[2 if hangup or stall else 1 :]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", int(rows), int(columns), 0, 0))
reader, writer = os.pipe()

if os.fork() == 0:
    if os.fork() == 0:
        # The grandchild: its parent leaves at once and init takes it. It only then takes the terminal, as a new
        # session, so that nothing hangs up when its first parent ends.
        os.close(master)
        os.close(reader)
        os.login_tty(slave)
        script = (
            'trap : INT; before=$(stty -g); "$@"; code=$?; after=$(stty -g); '
            'if [ "$before" = "$after" ]; then echo modes=restored; else echo modes=changed; fi; echo exit=$code'
        )
        os.write(writer, f"{os.getpid()}\n".encode())
        os.close(writer)
        os.execvp("sh", ["sh", "-c", script, "sh", *program])
    os._exit(0)

os.close(slave)
os.close(writer)
os.wait()
shell = os.read(reader, 64).decode()
sys.stdout.write(shell)
sys.stdout.flush()
if stall:
    import time

    time.sleep(1)
    child = subprocess.run(["pgrep", "-P", shell.strip()], capture_output=True, text=True).stdout.split()
    print(f"program={child[0] if child else 0}", flush=True)
    while subprocess.run(["pgrep", "-P", shell.strip()], capture_output=True).returncode == 0:
        time.sleep(0.1)
    sys.exit(0)
typing = True
while True:
    ready, _, _ = select.select([master] + ([0] if typing else []), [], [], 0.2)
    if master in ready:
        try:
            data = os.read(master, 65536)
        except OSError:
            data = b""
        if not data:
            break
        os.write(1, data)
        if hangup:
            # Says which process the program is (the shell holds it as its child) before nothing can tell.
            child = subprocess.run(["pgrep", "-P", shell.strip()], capture_output=True, text=True).stdout.split()
            print(f"program={child[0] if child else 0}", flush=True)
            os.close(master)
            sys.exit(0)
    if 0 in ready:
        data = os.read(0, 4096)
        if data:
            os.write(master, data)
        else:
            typing = False
