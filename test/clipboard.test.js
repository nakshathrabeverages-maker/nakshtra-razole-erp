import assert from "node:assert/strict";
import test from "node:test";
import { copyToClipboard } from "../scripts/clipboard.js";

test("copies text to the Windows clipboard", () => {
  let command;
  const result = copyToClipboard("https://example.com/reset", {
    platform: "win32",
    run: (...args) => {
      command = args;
      return { status: 0 };
    },
  });

  assert.deepEqual(result, { copied: true });
  assert.equal(command[0], "clip.exe");
  assert.equal(command[2].input, "https://example.com/reset");
});

test("reports clipboard failures and unsupported platforms", () => {
  assert.match(
    copyToClipboard("link", { platform: "win32", run: () => ({ status: 1 }) }).reason,
    /clip\.exe exited/,
  );
  assert.match(copyToClipboard("link", { platform: "linux" }).reason, /only on Windows/);
});
