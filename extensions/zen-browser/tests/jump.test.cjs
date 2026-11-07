const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadModule() {
  const source = readFileSync(path.join(__dirname, "..", "src", "util", "jump.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  const exports = {};
  runInNewContext(outputText, { exports });
  return exports;
}

const {
  normalizeTitle,
  classifyJump,
  appleScriptString,
  buildJumpScript,
  parseJumpOutput,
  isAutomationPermissionError,
  runJump,
  hudMessageForResult,
  hudMessageForError,
  buildSwitchToAsciiScript,
  parseInputSwitchOutput,
  buildRestoreInputSourceScript,
  withAsciiInputSource,
} = loadModule();

// The module runs in a separate vm realm; copy results into this realm before deepEqual.
const plain = (value) => JSON.parse(JSON.stringify(value));

test("normalizeTitle strips a trailing browser name, lower-cases and trims", () => {
  assert.equal(normalizeTitle("My Drive - Google Drive — Zen Browser "), "my drive - google drive");
  assert.equal(normalizeTitle("Docs - Zen"), "docs");
  assert.equal(normalizeTitle("Zen Garden - notes"), "zen garden - notes");
});

test("classifyJump fails when the title did not change", () => {
  assert.equal(classifyJump("SPIKE-ORIGIN", "SPIKE-ORIGIN", "My Drive"), "failed");
});

test("classifyJump succeeds when the new title contains the expected title", () => {
  assert.equal(classifyJump("SPIKE-ORIGIN", "My Drive - Google Drive", "My Drive - Google Drive"), "success");
});

test("classifyJump is unsure when the title changed but does not match", () => {
  assert.equal(classifyJump("SPIKE-ORIGIN", "Garmin SSO Portal", "Garmin Connect"), "unsure");
  assert.equal(classifyJump("SPIKE-ORIGIN", "New Tab", "My Drive"), "unsure");
  assert.equal(classifyJump("SPIKE-ORIGIN", "Anything", ""), "unsure");
});

test("classifyJump treats an unchanged title that already matches the expected title as success", () => {
  // Two tabs share a title, or the target is already the current tab: the title cannot change.
  assert.equal(classifyJump("YouTube", "YouTube", "YouTube"), "success");
});

test("appleScriptString escapes quotes, backslashes and newlines", () => {
  assert.equal(appleScriptString('a"b\\c\nd'), '"a\\"b\\\\c\\nd"');
  assert.equal(appleScriptString("plain"), '"plain"');
});

test("buildJumpScript sends the keys in order and never touches the clipboard", () => {
  const script = buildJumpScript("https://www.reddit.com/");
  const order = [
    "key code 53",
    'keystroke "l" using {command down}',
    'keystroke "% " & "https://www.reddit.com/"',
    "key code 125",
    "key code 36",
  ].map((needle) => script.indexOf(needle));
  assert.ok(order.every((i) => i >= 0), `missing a key step: ${order}`);
  assert.deepEqual(plain(order), plain([...order].sort((a, b) => a - b)));
  assert.ok(script.split('frontmost of process "zen"').length - 1 >= 2, "needs two frontmost checks");
  assert.match(script, /delay 0\.6\b/);
  assert.ok(!script.includes("clipboard"));
});

test("buildJumpScript polls the title after Enter and stops as soon as it changes", () => {
  const script = buildJumpScript("https://www.reddit.com/");
  const afterEnter = script.slice(script.indexOf("key code 36"));
  assert.ok(!script.includes("delay 1.5"), "no fixed 1.5 s wait any more");
  assert.match(afterEnter, /repeat 15 times/);
  assert.ok(afterEnter.includes("if titleAfter is not titleBefore then exit repeat"));
  assert.ok(afterEnter.indexOf("delay 0.1") < afterEnter.indexOf("name of front window"), "waits, then reads the title");
  assert.ok(afterEnter.endsWith('return "OK" & linefeed & titleBefore & linefeed & titleAfter'));
});

test("buildJumpScript re-checks that Zen is frontmost between Down and Enter", () => {
  const script = buildJumpScript("https://www.reddit.com/");
  const between = script.slice(script.indexOf("key code 125"), script.indexOf("key code 36"));
  assert.ok(between.includes('frontmost of process "zen"'));
  assert.ok(between.includes("ABORT:focus-lost"));
});

test("buildJumpScript cannot be broken out of by quotes in the URL", () => {
  const script = buildJumpScript('https://x.example/?q="a"\\b');
  assert.ok(!script.includes('q="a"'));
  assert.ok(script.includes('q=\\"a\\"\\\\b'));
});

test("parseJumpOutput reads an OK result and both abort reasons, and rejects garbage", () => {
  assert.deepEqual(plain(parseJumpOutput("OK\nSPIKE-ORIGIN\nMy Drive")), {
    status: "done",
    before: "SPIKE-ORIGIN",
    after: "My Drive",
  });
  assert.deepEqual(plain(parseJumpOutput("OK\nonly before")), { status: "done", before: "only before", after: "" });
  assert.deepEqual(plain(parseJumpOutput("ABORT:not-frontmost")), { status: "aborted", reason: "not-frontmost" });
  assert.deepEqual(plain(parseJumpOutput("ABORT:focus-lost")), { status: "aborted", reason: "focus-lost" });
  assert.throws(() => parseJumpOutput("whatever"));
});

test("isAutomationPermissionError recognises the macOS permission errors only", () => {
  assert.equal(
    isAutomationPermissionError(new Error("Not authorized to send Apple events to System Events. (-1743)")),
    true,
  );
  assert.equal(isAutomationPermissionError(new Error("osascript is not allowed to send keystrokes. (1002)")), true);
  assert.equal(isAutomationPermissionError(new Error("osascript is not allowed assistive access. (-25211)")), true);
  assert.equal(isAutomationPermissionError(new Error("syntax error")), false);
  // Zen running with no window: an "Invalid index" error that must not be reported as a permission problem.
  assert.equal(
    isAutomationPermissionError(new Error('Can\'t get window 1 of process "zen". Invalid index. (-1719)')),
    false,
  );
  assert.equal(isAutomationPermissionError("not an error object"), false);
});

const done = (before, after) => ({ status: "done", before, after });

function fakeAttempts(results) {
  let calls = 0;
  return {
    attempt: async () => results[calls++],
    calls: () => calls,
  };
}

test("runJump does not replay the keys when the title matched the expected title before and after", async () => {
  const fake = fakeAttempts([done("YouTube", "YouTube"), done("YouTube", "YouTube")]);
  const result = await runJump(fake.attempt, "YouTube");
  assert.equal(result.outcome, "success");
  assert.equal(result.attempts, 1);
  assert.equal(fake.calls(), 1);
});

test("runJump returns after one attempt on success", async () => {
  const fake = fakeAttempts([done("A", "My Drive")]);
  const result = await runJump(fake.attempt, "My Drive");
  assert.equal(result.outcome, "success");
  assert.equal(result.attempts, 1);
  assert.equal(fake.calls(), 1);
});

test("runJump retries once when nothing changed, then succeeds", async () => {
  const fake = fakeAttempts([done("A", "A"), done("A", "My Drive")]);
  const result = await runJump(fake.attempt, "My Drive");
  assert.equal(result.outcome, "success");
  assert.equal(result.attempts, 2);
});

test("runJump gives up after two attempts that changed nothing", async () => {
  const fake = fakeAttempts([done("A", "A"), done("A", "A"), done("A", "My Drive")]);
  const result = await runJump(fake.attempt, "My Drive");
  assert.equal(result.outcome, "failed");
  assert.equal(result.attempts, 2);
  assert.equal(fake.calls(), 2);
});

test("runJump never retries an unsure result", async () => {
  const fake = fakeAttempts([done("A", "Garmin SSO Portal"), done("A", "My Drive")]);
  const result = await runJump(fake.attempt, "Garmin Connect");
  assert.equal(result.outcome, "unsure");
  assert.equal(result.after, "Garmin SSO Portal");
  assert.equal(fake.calls(), 1);
});

test("runJump stops at once when the script aborted, so no further keys are sent", async () => {
  const fake = fakeAttempts([{ status: "aborted", reason: "not-frontmost" }, done("A", "My Drive")]);
  const result = await runJump(fake.attempt, "My Drive");
  assert.equal(result.outcome, "aborted");
  assert.equal(result.reason, "not-frontmost");
  assert.equal(result.attempts, 1);
  assert.equal(fake.calls(), 1);
});

test("hudMessageForError turns any thrown error into a visible message", () => {
  assert.equal(
    hudMessageForError(new Error("Not authorized to send Apple events to System Events. (-1743)")),
    "Allow this app under System Settings → Privacy & Security → Automation (System Events) and Accessibility",
  );
  assert.equal(
    hudMessageForError(new Error('Can\'t get window 1 of process "zen". Invalid index. (-1719)')),
    'Couldn\'t switch — Can\'t get window 1 of process "zen". Invalid index. (-1719)',
  );
  assert.equal(hudMessageForError("boom"), "Couldn't switch — boom");
});

test("buildSwitchToAsciiScript asks macOS for the ASCII-capable source and selects it", () => {
  const script = buildSwitchToAsciiScript();
  assert.ok(script.includes("TISCopyCurrentKeyboardInputSource"));
  assert.ok(script.includes("TISCopyCurrentASCIICapableKeyboardInputSource"));
  assert.ok(script.includes("TISSelectInputSource"));
  assert.ok(!script.includes("clipboard"));
});

test("parseInputSwitchOutput reads SAME and SWITCHED, and rejects errors and garbage", () => {
  assert.deepEqual(plain(parseInputSwitchOutput("SAME")), { switched: false });
  assert.deepEqual(plain(parseInputSwitchOutput("SWITCHED:com.apple.inputmethod.TCIM.Zhuyin")), {
    switched: true,
    previousId: "com.apple.inputmethod.TCIM.Zhuyin",
  });
  assert.throws(() => parseInputSwitchOutput("ERROR:select failed -50"), /select failed/);
  assert.throws(() => parseInputSwitchOutput("whatever"));
});

test("buildRestoreInputSourceScript embeds the id and refuses ids that could break out of the script", () => {
  assert.ok(buildRestoreInputSourceScript("com.apple.inputmethod.TCIM.Zhuyin").includes("com.apple.inputmethod.TCIM.Zhuyin"));
  assert.ok(buildRestoreInputSourceScript("com.apple.inputmethod.TCIM.Zhuyin").includes("TISSelectInputSource"));
  assert.throws(() => buildRestoreInputSourceScript('x"); do shell script("echo pwned'));
  assert.throws(() => buildRestoreInputSourceScript("has space"));
  assert.throws(() => buildRestoreInputSourceScript(""));
});

function fakeInputSource({ sw = { switched: false }, switchFails = false, restoreFails = false } = {}) {
  const calls = [];
  return {
    calls,
    deps: {
      switchToAscii: async () => {
        calls.push("switch");
        if (switchFails) throw new Error("cannot switch");
        return sw;
      },
      restore: async (id) => {
        calls.push(`restore:${id}`);
        if (restoreFails) throw new Error("cannot restore");
      },
    },
  };
}

test("withAsciiInputSource leaves the input source alone when it is already ASCII", async () => {
  const fake = fakeInputSource({ sw: { switched: false } });
  const result = await withAsciiInputSource(fake.deps, async () => {
    fake.calls.push("run");
    return 42;
  });
  assert.deepEqual(plain(result), { status: "ok", value: 42 });
  assert.deepEqual(plain(fake.calls), ["switch", "run"]);
});

test("withAsciiInputSource switches first and restores the previous source after the run", async () => {
  const fake = fakeInputSource({ sw: { switched: true, previousId: "zhuyin" } });
  const result = await withAsciiInputSource(fake.deps, async () => {
    fake.calls.push("run");
    return "done";
  });
  assert.deepEqual(plain(result), { status: "ok", value: "done" });
  assert.deepEqual(plain(fake.calls), ["switch", "run", "restore:zhuyin"]);
});

test("withAsciiInputSource restores the previous source even when the run throws", async () => {
  const fake = fakeInputSource({ sw: { switched: true, previousId: "zhuyin" } });
  await assert.rejects(
    withAsciiInputSource(fake.deps, async () => {
      fake.calls.push("run");
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.deepEqual(plain(fake.calls), ["switch", "run", "restore:zhuyin"]);
});

test("withAsciiInputSource does not run, and does not restore, when switching fails", async () => {
  const fake = fakeInputSource({ switchFails: true });
  const result = await withAsciiInputSource(fake.deps, async () => {
    fake.calls.push("run");
    return 1;
  });
  assert.deepEqual(plain(result), { status: "switch-failed" });
  assert.deepEqual(plain(fake.calls), ["switch"]);
});

test("withAsciiInputSource still returns the result when restoring fails", async () => {
  const fake = fakeInputSource({ sw: { switched: true, previousId: "zhuyin" }, restoreFails: true });
  const result = await withAsciiInputSource(fake.deps, async () => "kept");
  assert.deepEqual(plain(result), { status: "ok", value: "kept" });
});

test("hudMessageForResult explains an input-source failure", () => {
  assert.equal(
    hudMessageForResult({ outcome: "aborted", attempts: 0, reason: "input-source" }),
    "Couldn't switch to an English input source — switch manually and try again",
  );
});

test("hudMessageForResult uses the agreed copy for every outcome", () => {
  assert.equal(hudMessageForResult({ outcome: "success", attempts: 1 }), "Switched to tab");
  assert.equal(
    hudMessageForResult({ outcome: "unsure", attempts: 1, after: "Garmin SSO Portal" }),
    'Switched, but couldn\'t confirm — Zen shows "Garmin SSO Portal"',
  );
  assert.equal(
    hudMessageForResult({ outcome: "failed", attempts: 2 }),
    "Couldn't switch — nothing changed after 2 tries",
  );
  assert.equal(
    hudMessageForResult({ outcome: "aborted", attempts: 1, reason: "not-frontmost" }),
    "Cancelled — Zen wasn't in front",
  );
  assert.equal(
    hudMessageForResult({ outcome: "aborted", attempts: 1, reason: "focus-lost" }),
    "Cancelled — Zen wasn't in front",
  );
  assert.equal(
    hudMessageForResult({ outcome: "aborted", attempts: 1, reason: "no-permission" }),
    "Allow this app under System Settings → Privacy & Security → Automation (System Events) and Accessibility",
  );
});
