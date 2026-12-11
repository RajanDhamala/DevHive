export function githubCloneUrl(value: string | null): string | null {
  const match = value?.match(/^https?:\/\/github\.com\/([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100}?)(?:\.git)?\/?$/i);
  if (!match || match[2] === "." || match[2] === ".." || match[2] === ".git") return null;
  return `https://github.com/${match[1]}/${match[2]}.git`;
}

export function projectWorkspacePath(id: string) {
  return `/workspace/projects/${id}`;
}
