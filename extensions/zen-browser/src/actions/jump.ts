import { runAppleScript } from "@raycast/utils";
import { TabEntry } from "../interfaces";
import {
  buildJumpScript,
  buildRestoreInputSourceScript,
  buildSwitchToAsciiScript,
  isAutomationPermissionError,
  JumpResult,
  parseInputSwitchOutput,
  parseJumpOutput,
  runJump,
  withAsciiInputSource,
} from "../util/jump";

// One attempt takes a few seconds of deliberate waits; runAppleScript's default 10 s limit
// would kill osascript mid-keystroke on a slow machine, so give it more room.
const SCRIPT_TIMEOUT_MS = 15000;

async function runJumpScripts(entry: TabEntry): Promise<JumpResult> {
  try {
    return await runJump(
      async () => parseJumpOutput(await runAppleScript(buildJumpScript(entry.url), { timeout: SCRIPT_TIMEOUT_MS })),
      entry.title,
    );
  } catch (e) {
    if (isAutomationPermissionError(e)) return { outcome: "aborted", attempts: 1, reason: "no-permission" };
    throw e;
  }
}

export async function jumpToTab(entry: TabEntry): Promise<JumpResult> {
  const outcome = await withAsciiInputSource(
    {
      switchToAscii: async () =>
        parseInputSwitchOutput(await runAppleScript(buildSwitchToAsciiScript(), { language: "JavaScript" })),
      restore: async (previousId) => {
        const output = await runAppleScript(buildRestoreInputSourceScript(previousId), { language: "JavaScript" });
        if (output.trim() !== "OK") throw new Error(output);
      },
    },
    () => runJumpScripts(entry),
  );
  // Nothing was typed when the input source could not be switched.
  if (outcome.status === "switch-failed") return { outcome: "aborted", attempts: 0, reason: "input-source" };
  return outcome.value;
}
