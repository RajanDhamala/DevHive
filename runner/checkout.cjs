const { execFileSync } = require("node:child_process");
const { lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } = require("node:fs");

const [id, repository, previousRepository] = process.argv.slice(1);
const directory = "/workspace/projects";
const githubRepository = /^https:\/\/github\.com\/[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}\.git$/i;

function git(args) {
  return execFileSync("git", [
    "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
    "-c", "http.followRedirects=false", "-c", "core.hooksPath=/dev/null", ...args,
  ], {
    encoding: "utf8",
    timeout: 70_000,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  }).trim();
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

function checkout() {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw new Error("Invalid project ID");
  if (!githubRepository.test(repository) || (previousRepository && !githubRepository.test(previousRepository))) throw new Error("Invalid repository URL");

  mkdirSync(directory, { recursive: true });
  if (realpathSync(directory) !== directory) throw new Error("Invalid workspace directory");
  const destination = `${directory}/${id}`;
  if (exists(destination)) {
    if (realpathSync(destination) === destination &&
        git(["-C", destination, "rev-parse", "--show-toplevel"]) === destination) {
      const origin = git(["-C", destination, "config", "--local", "--no-includes", "--get", "remote.origin.url"]);
      if (origin === repository) return;
      if (previousRepository && origin === previousRepository) {
        const config = `${destination}/.git/config`;
        if (!lstatSync(config).isFile() || realpathSync(config) !== config) throw new Error("Invalid checkout config");
        git(["-C", destination, "config", "--local", "--no-includes", "remote.origin.url", repository]);
        return;
      }
    }
    throw new Error("Workspace path is occupied");
  }

  if (previousRepository) throw new Error("Workspace path is missing");

  const temporary = mkdtempSync(`${directory}/.checkout-`);
  try {
    const clone = `${temporary}/repo`;
    git(["clone", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", repository, clone]);
    if (exists(destination)) throw new Error("Workspace path is occupied");
    renameSync(clone, destination);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  checkout();
} catch {
  console.error("The workspace checkout did not complete.");
  process.exitCode = 1;
}
