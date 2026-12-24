/** Seconds after its TERM at which a `lateStarter` starts its child: later than the first looks of a stop. */
const STARTS_AFTER = 0.5;

/**
 * A shell command that leaves its session, ignores TERM, and `STARTS_AFTER` its TERM starts a process that does the
 * same in a session of yet another one: what a runner that replaces the workers it lost does while it is stopped.
 * Each writes its pid in `file`, the starter first.
 */
export const lateStarter = (file: string) => `perl -e '
  use POSIX;
  sub alone {
    POSIX::setsid();
    open my $file, ">>", "${file}";
    print $file "$$\\n";
  }
  my $asked = 0;
  $SIG{TERM} = sub { $asked = 1 };
  alone();
  select(undef, undef, undef, 0.05) until $asked;
  $SIG{TERM} = "IGNORE";
  select(undef, undef, undef, ${STARTS_AFTER});
  alone() unless fork;
  sleep 60;
' >/dev/null 2>&1 </dev/null`;
