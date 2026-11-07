export const RESULT_WAIT_SECONDS = 0.6;
export const VERIFY_WAIT_SECONDS = 1.5; // upper bound: the title is polled and the wait ends as soon as it changes
export const VERIFY_POLL_SECONDS = 0.1;
export const MAX_RETRIES = 1;

export type AbortReason = "not-frontmost" | "focus-lost" | "no-permission" | "input-source";

export type JumpAttempt =
  | { status: "aborted"; reason: AbortReason }
  | { status: "done"; before: string; after: string };

export type JumpResult = {
  outcome: "success" | "unsure" | "failed" | "aborted";
  attempts: number;
  before?: string;
  after?: string;
  reason?: AbortReason;
};

export function normalizeTitle(title: string): string {
  return title
    .replace(/\s+[—-]\s+Zen(?: Browser)?\s*$/i, "")
    .trim()
    .toLowerCase();
}

export function classifyJump(before: string, after: string, expectedTitle: string): "success" | "unsure" | "failed" {
  const normalizedAfter = normalizeTitle(after);
  const expected = normalizeTitle(expectedTitle);
  // Checked first: two tabs can share a title, or the target can already be the current tab,
  // so an unchanged title that matches the expected one is not evidence that nothing happened.
  if (expected && normalizedAfter.includes(expected)) return "success";
  if (normalizedAfter === normalizeTitle(before)) return "failed";
  return "unsure";
}

export function appleScriptString(s: string): string {
  const escaped = s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return `"${escaped}"`;
}

// Drives Zen's own address bar: "% " restricts it to open tabs, so the first row is a
// "Switch to Tab" result. Zen is checked to be frontmost before the first key and again
// before Enter, so keystrokes never land in another app.
export function buildJumpScript(url: string): string {
  return [
    'tell application "Zen" to activate',
    "set zenReady to false",
    'tell application "System Events"',
    "  repeat 10 times",
    '    if frontmost of process "zen" then',
    "      set zenReady to true",
    "      exit repeat",
    "    end if",
    "    delay 0.1",
    "  end repeat",
    '  if not zenReady then return "ABORT:not-frontmost"',
    '  set titleBefore to name of front window of process "zen"',
    "  key code 53",
    "  delay 0.2",
    '  keystroke "l" using {command down}',
    "  delay 0.3",
    `  keystroke "% " & ${appleScriptString(url)}`,
    `  delay ${RESULT_WAIT_SECONDS}`,
    '  if not (frontmost of process "zen") then return "ABORT:focus-lost"',
    "  key code 125",
    "  delay 0.3",
    '  if not (frontmost of process "zen") then return "ABORT:focus-lost"',
    "  key code 36",
    "  set titleAfter to titleBefore",
    `  repeat ${Math.round(VERIFY_WAIT_SECONDS / VERIFY_POLL_SECONDS)} times`,
    `    delay ${VERIFY_POLL_SECONDS}`,
    '    set titleAfter to name of front window of process "zen"',
    "    if titleAfter is not titleBefore then exit repeat",
    "  end repeat",
    "end tell",
    'return "OK" & linefeed & titleBefore & linefeed & titleAfter',
  ].join("\n");
}

export function parseJumpOutput(stdout: string): JumpAttempt {
  const lines = stdout.split("\n");
  if (lines[0] === "ABORT:not-frontmost") return { status: "aborted", reason: "not-frontmost" };
  if (lines[0] === "ABORT:focus-lost") return { status: "aborted", reason: "focus-lost" };
  if (lines[0] === "OK") return { status: "done", before: lines[1] ?? "", after: lines[2] ?? "" };
  throw new Error(`Unexpected output from the jump script: ${stdout}`);
}

// Duck-typed on purpose: an error can come from another realm, where instanceof Error fails.
export function isAutomationPermissionError(e: unknown): boolean {
  if (typeof e !== "object" || e === null || !("message" in e)) return false;
  const message = String((e as { message: unknown }).message);
  // -1719 is deliberately absent: it also means "Invalid index" (for example Zen running with no window).
  return ["-1743", "Not authorized to send Apple events", "(1002)", "not allowed assistive access", "-25211"].some(
    (signature) => message.includes(signature),
  );
}

export type InputSwitch = { switched: boolean; previousId?: string };

export type InputSourceDeps = {
  switchToAscii: () => Promise<InputSwitch>;
  restore: (previousId: string) => Promise<void>;
};

// An input method such as Zhuyin would turn the typed "% https://..." into composition text, so the
// ASCII-capable layout is selected for the jump. Selecting it takes a moment to reach the key events.
export function buildSwitchToAsciiScript(): string {
  return [
    'ObjC.import("Carbon");',
    'ObjC.import("Foundation");',
    "function idOf(source) {",
    "  return ObjC.unwrap(ObjC.castRefToObject($.TISGetInputSourceProperty(source, $.kTISPropertyInputSourceID)));",
    "}",
    "var current = $.TISCopyCurrentKeyboardInputSource();",
    "var ascii = $.TISCopyCurrentASCIICapableKeyboardInputSource();",
    "var currentId = idOf(current);",
    "var out;",
    "if (currentId === idOf(ascii)) {",
    '  out = "SAME";',
    "} else {",
    "  var status = $.TISSelectInputSource(ascii);",
    "  if (status !== 0) {",
    '    out = "ERROR:select failed " + status;',
    "  } else {",
    "    $.NSThread.sleepForTimeInterval(0.15);",
    '    out = "SWITCHED:" + currentId;',
    "  }",
    "}",
    "out;",
  ].join("\n");
}

export function parseInputSwitchOutput(stdout: string): InputSwitch {
  const output = stdout.trim();
  if (output === "SAME") return { switched: false };
  if (output.startsWith("SWITCHED:") && output.length > "SWITCHED:".length) {
    return { switched: true, previousId: output.slice("SWITCHED:".length) };
  }
  if (output.startsWith("ERROR:")) throw new Error(output.slice("ERROR:".length));
  throw new Error(`Unexpected output from the input source script: ${stdout}`);
}

export function buildRestoreInputSourceScript(previousId: string): string {
  // The id comes from macOS, but it is embedded in a script, so only plain identifier characters are allowed.
  if (!/^[A-Za-z0-9._-]+$/.test(previousId)) throw new Error(`Invalid input source id: ${previousId}`);
  return [
    'ObjC.import("Carbon");',
    `var filter = $.NSDictionary.dictionaryWithObjectForKey($(${JSON.stringify(previousId)}), ObjC.castRefToObject($.kTISPropertyInputSourceID));`,
    "var list = ObjC.castRefToObject($.TISCreateInputSourceList(filter, true));",
    'var out = "ERROR:input source not found";',
    "if (list.count > 0) {",
    "  var status = $.TISSelectInputSource(list.objectAtIndex(0));",
    '  out = status === 0 ? "OK" : "ERROR:select failed " + status;',
    "}",
    "out;",
  ].join("\n");
}

// Runs `run` with an ASCII-capable input source selected and always puts the previous one back,
// also when `run` throws. Failing to restore is swallowed: the result of the run matters more.
export async function withAsciiInputSource<T>(
  deps: InputSourceDeps,
  run: () => Promise<T>,
): Promise<{ status: "ok"; value: T } | { status: "switch-failed" }> {
  let input: InputSwitch;
  try {
    input = await deps.switchToAscii();
  } catch {
    return { status: "switch-failed" };
  }
  try {
    return { status: "ok", value: await run() };
  } finally {
    if (input.switched && input.previousId) {
      try {
        await deps.restore(input.previousId);
      } catch {
        // Nothing more can be done if macOS refuses to switch back.
      }
    }
  }
}

export async function runJump(attempt: () => Promise<JumpAttempt>, expectedTitle: string): Promise<JumpResult> {
  let attempts = 0;
  for (;;) {
    attempts++;
    const result = await attempt();
    if (result.status === "aborted") return { outcome: "aborted", attempts, reason: result.reason };
    const outcome = classifyJump(result.before, result.after, expectedTitle);
    if (outcome === "failed" && attempts <= MAX_RETRIES) continue;
    return { outcome, attempts, before: result.before, after: result.after };
  }
}

// For errors thrown while running the script: the main window is already closed by then,
// so a thrown error must still become a visible HUD message.
export function hudMessageForError(e: unknown): string {
  if (isAutomationPermissionError(e)) {
    return hudMessageForResult({ outcome: "aborted", attempts: 1, reason: "no-permission" });
  }
  const message =
    typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return `Couldn't switch — ${message}`;
}

export function hudMessageForResult(result: JumpResult): string {
  switch (result.outcome) {
    case "success":
      return "Switched to tab";
    case "unsure":
      return `Switched, but couldn't confirm — Zen shows "${result.after ?? ""}"`;
    case "failed":
      return `Couldn't switch — nothing changed after ${result.attempts} tries`;
    case "aborted":
      if (result.reason === "no-permission") {
        return "Allow this app under System Settings → Privacy & Security → Automation (System Events) and Accessibility";
      }
      if (result.reason === "input-source") {
        return "Couldn't switch to an English input source — switch manually and try again";
      }
      return "Cancelled — Zen wasn't in front";
  }
}
