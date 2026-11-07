import { runAppleScript } from "@raycast/utils";
import { TabEntry } from "../interfaces";
import { buildJumpScript, isAutomationPermissionError, JumpResult, parseJumpOutput, runJump } from "../util/jump";

// One attempt takes about 5 s of deliberate waits; runAppleScript's default 10 s limit
// would kill osascript mid-keystroke on a slow machine, so give it more room.
const SCRIPT_TIMEOUT_MS = 15000;

export async function jumpToTab(entry: TabEntry): Promise<JumpResult> {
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
