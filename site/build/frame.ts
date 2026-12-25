// Menisk's frame (kit/frame.ts), as the plugin that the build and the server of the site load (bunfig.toml).
import { framing } from "../kit/frame.ts";

export default framing({ name: "menisk", logo: "./logo.svg" }, (path) => Bun.file(path).text());
