// Serves a folder over https for the release job: the install script is tried on the path a person's takes
// (Invoke-WebRequest, a certificate checked by Windows), not on a file: address. Usage: bun serve-https.ts DIR CERT KEY PORT
const [folder, cert, key, port] = process.argv.slice(2);
if (!folder || !cert || !key || !port) throw new Error("usage: serve-https.ts DIR CERT KEY PORT");

Bun.serve({
  port: Number(port),
  hostname: "127.0.0.1",
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(request) {
    const name = new URL(request.url).pathname.replace(/^\/+/, "");
    if (name.includes("..") || name.includes("/")) return new Response("no", { status: 404 });
    const file = Bun.file(`${folder}/${name}`);
    return (await file.exists()) ? new Response(file) : new Response("no", { status: 404 });
  },
});
console.log(`serving ${folder} on https://127.0.0.1:${port}`);
