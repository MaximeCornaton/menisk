/** The lines of the reason the hook gives: what it says of each command, then what that means for the whole call. */
export const reasonLines = <Line>(...lines: Line[]) => [...lines, "Nothing of this call ran."];
