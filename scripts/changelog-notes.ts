// Prints the notes of a tag, for its release: `bun scripts/changelog-notes.ts v1.2.3`.
// Not part of the program.
import { CHANGELOG, notesOf } from "./changelog.ts";
import { refusing } from "./refusal.ts";

const [tag = ""] = process.argv.slice(2);
await refusing(async () => console.log(notesOf(tag, await Bun.file(CHANGELOG).text())));
