import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { extract } from "tar-stream";
import type { RunnerPlan } from "./protocol.js";

const sourceFile = /(?:^|\/)(?:README[^/]*|Dockerfile|Makefile|package\.json|go\.mod|Cargo\.toml|pyproject\.toml|requirements\.txt|[^/]+\.(?:[cm]?[jt]sx?|go|rs|py|rb|java|kt|php|cs|swift|c|cpp|h|vue|svelte|sql|prisma|md))$/i;
const excluded = /(?:^|\/)(?:\.|node_modules\/|dist\/|build\/|vendor\/|coverage\/|generated\/)|(?:secret|credential|\.min\.|\.generated\.)/i;
const priority = (path: string) =>
  /^(?:README|Dockerfile|package\.json|go\.mod|Cargo\.toml|pyproject\.toml)/i.test(path) ? 0 :
  /(?:^|\/)(?:main|index|app|server|routes|schema)\./i.test(path) ? 1 : 2;

// Only stream regular text files. The checkout never becomes a host directory or a CLI working directory.
export async function readSnapshot(input: Readable, plan: Pick<RunnerPlan, "id" | "repositoryUrl">) {
  const metadata = new Map<string, string>();
  const sources: { path: string; text: string }[] = [];
  let bytes = 0;
  let entries = 0;
  const archive = extract();
  archive.on("entry", (header, stream, next) => {
    if (++entries > 50_000) return next(new Error("Too many entries"));
    const path = header.name.slice(plan.id.length + 1);
    const meta = /^\.git\/(?:config|HEAD|refs\/heads\/.+)$/.test(path);
    const include = header.name.startsWith(plan.id + "/") && header.type === "file" &&
      path.length <= 240 && !/[\x00-\x1f\\]/.test(path) && !path.split("/").includes("..") &&
      (meta || (sources.length < 512 && !excluded.test(path) && sourceFile.test(path)));
    let content = "";
    stream.on("error", next);
    stream.on("end", () => {
      if (content && !content.includes("\0")) {
        if (meta) metadata.set(path, content.trim());
        else sources.push({ path, text: content });
      }
      next();
    });
    if (!include) return stream.resume();
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      if (content.length < 6000) content += String(chunk).slice(0, 6000 - content.length);
    });
  });
  await pipeline(input, async function* (chunks) {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      if (bytes > 256 * 1024 * 1024) throw new Error("Checkout exceeds the snapshot limit");
      yield chunk;
    }
  }, archive);

  const origin = metadata.get(".git/config")?.match(/^\[remote "origin"\]\s+url\s*=\s*(\S+)/m)?.[1];
  const head = metadata.get(".git/HEAD") ?? "";
  const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1];
  const commit = branch ? metadata.get(".git/refs/heads/" + branch) : head;
  if (origin !== plan.repositoryUrl || !commit || !/^[a-f0-9]{40}$/.test(commit) || !sources.length) {
    throw new Error("Missing or mismatched checkout");
  }

  sources.sort((a, b) => priority(a.path) - priority(b.path));
  const excerpts = [];
  let remaining = 64_000;
  for (const file of sources) {
    if (remaining <= 0) break;
    excerpts.push({ path: file.path, text: file.text.slice(0, remaining) });
    remaining -= file.text.length;
  }
  return { branch, commit, paths: sources.map(file => file.path), excerpts };
}
