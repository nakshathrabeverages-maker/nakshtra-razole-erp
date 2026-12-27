import { spawnSync } from "node:child_process";

export function copyToClipboard(text, { platform = process.platform, run = spawnSync } = {}) {
  if (platform !== "win32") {
    return { copied: false, reason: "Automatic clipboard copy is supported only on Windows." };
  }

  const result = run("clip.exe", [], {
    input: text,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) return { copied: false, reason: result.error.message };
  if (result.status !== 0) {
    return { copied: false, reason: `clip.exe exited with status ${result.status}.` };
  }
  return { copied: true };
}
