// Checks the example shop and keeps the report, so that the site always shows what this version really finds.
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const server = createServer(async (request, response) => {
  const page = await readFile(`public/demo${request.url!.startsWith("/de/") ? "/de" : ""}/index.html`);
  response.setHeader("content-type", "text/html").end(page);
}).listen(Number(process.env.PORT ?? 3000), "localhost");
await new Promise((resolve) => server.once("listening", resolve));
const out = await mkdtemp(join(tmpdir(), "layoutsnag-"));
const shop = `localhost:${(server.address() as AddressInfo).port}`;
const { code, text } = await new Promise<{ code: unknown; text: string }>((resolve) =>
  execFile(process.execPath, ["../src/cli.ts", shop, "--languages", "en,de", "--out", out], (error, stdout, stderr) => resolve({ code: error?.code ?? 0, text: stdout + stderr })),
);
console.log(text);
if (code === 1) await copyFile(join(out, "index.html"), "public/demo/report.html");
await rm(out, { recursive: true });
server.close();
// The German shop is broken on purpose. Without findings, something is wrong with layoutsnag.
if (code !== 1) process.exit(1);
