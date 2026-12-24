"""Runs a command as a person's terminal would: on a pseudo-terminal that is its controlling terminal.

The first line of the output is its pid. What this program reads on its input goes to the terminal, so a
test types Ctrl-C by writing the byte 3. A TERM it gets goes on to the command. It ends with the status of the command (128 + n for a signal), when the command ends.
"""
import os
import pty
import select
import signal
import sys

pid, master = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])
# Asked to stop, it passes the request on: a command that is the only one to hear it would outlive the test.
def pass_on(signum, frame):
    try:
        os.kill(pid, signum)
    except ProcessLookupError:
        pass  # the command has ended already


signal.signal(signal.SIGTERM, pass_on)
# Said once the request is heard: a test asks it to stop as soon as it has read this.
os.write(1, f"{pid}\n".encode())
typing = True
status = None
while status is None:
    ready, _, _ = select.select([master] + ([0] if typing else []), [], [], 0.2)
    if master in ready:
        try:
            data = os.read(master, 4096)
        except OSError:
            data = b""
        if data:
            os.write(1, data)
    if 0 in ready:
        data = os.read(0, 4096)
        if data:
            os.write(master, data)
        else:
            typing = False
    # The program ends when its command does, even if something it started still holds the terminal open:
    # Linux gives no end of file on the master while one does.
    done, state = os.waitpid(pid, os.WNOHANG)
    if done:
        status = os.waitstatus_to_exitcode(state)
sys.exit(status if status >= 0 else 128 - status)
