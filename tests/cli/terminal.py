"""Runs a command as a person's terminal would: on a pseudo-terminal that is its controlling terminal.

The first line of the output is its pid. What this program reads on its input goes to the terminal, so a
test types Ctrl-C by writing the byte 3. A TERM it gets goes on to the command. It ends with the status of the command (128 + n for a signal), when the command ends.
"""
import os
import pty
import select
import signal
import sys

# Asked to stop, it passes the request on: were it the only one to hear it, the command would outlive the test.
# So a TERM waits from before the command exists until this program can pass it on, however slow the machine is.
STOP = {signal.SIGTERM}
signal.pthread_sigmask(signal.SIG_BLOCK, STOP)
pid, master = pty.fork()
if pid == 0:
    signal.pthread_sigmask(signal.SIG_UNBLOCK, STOP)
    os.execvp(sys.argv[1], sys.argv[1:])
os.write(1, f"{pid}\n".encode())


def pass_on(signum, frame):
    try:
        os.kill(pid, signum)
    except ProcessLookupError:
        pass  # the command has ended already


signal.signal(signal.SIGTERM, pass_on)
signal.pthread_sigmask(signal.SIG_UNBLOCK, STOP)


def forward():
    """Writes on the output a piece of what the terminal holds, and says whether there was one."""
    try:
        data = os.read(master, 4096)
    except OSError:
        return False
    if data:
        os.write(1, data)
    return bool(data)


typing = True
status = None
while status is None:
    ready, _, _ = select.select([master] + ([0] if typing else []), [], [], 0.2)
    if master in ready:
        forward()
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
# What was written just before the end may still be there. It is read until nothing waits, and no further: what holds
# the terminal open in silence does not keep this program.
while select.select([master], [], [], 0)[0] and forward():
    pass
sys.exit(status if status >= 0 else 128 - status)
