"""Runs a command as a person's terminal would: on a pseudo-terminal that is its controlling terminal.

The first line of the output is its pid. What this program reads on its input goes to the terminal, so a
test types Ctrl-C by writing the byte 3. It ends with the status of the command (128 + n for a signal).
"""
import os
import pty
import select
import sys

pid, master = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])
os.write(1, f"{pid}\n".encode())
typing = True
while True:
    ready, _, _ = select.select([master] + ([0] if typing else []), [], [])
    if master in ready:
        try:
            data = os.read(master, 4096)
        except OSError:
            break
        if not data:
            break
        os.write(1, data)
    if 0 in ready:
        data = os.read(0, 4096)
        if data:
            os.write(master, data)
        else:
            typing = False
code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
sys.exit(code if code >= 0 else 128 - code)
