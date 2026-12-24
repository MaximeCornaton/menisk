/**
 * The one place beside the queue: a command that the lost queue cannot hold takes it for as long as its process lives,
 * so that such commands run one at a time. The system gives it back when that process ends, however it ends.
 */
export interface PlaceBeside {
  /** `taken`: this process holds it. `held`: another does. `impossible`: the folder or the system gives no such place. */
  take: () => "taken" | "held" | "impossible";
}
