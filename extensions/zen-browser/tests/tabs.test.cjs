const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function loadModule() {
  const source = readFileSync(path.join(__dirname, "..", "src", "util", "tabs.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  });
  const exports = {};
  runInNewContext(outputText, { exports });
  return exports;
}

const {
  currentEntry,
  buildTabEntries,
  buildOpenTabEntries,
  dedupeHistory,
  matchesQuery,
  hasPrefixCollision,
  tabLabel,
} = loadModule();

// The module runs in a separate vm realm, so its arrays have a different prototype
// and strict deepEqual rejects them; copy into this realm before comparing.
const plain = (value) => JSON.parse(JSON.stringify(value));

const tab = (url, title, extra = {}) => ({ entries: [{ url, title }], index: 1, ...extra });

const session = {
  spaces: [{ uuid: "S1", name: "Health&Game" }],
  folders: [{ id: "F1", name: "Social Media" }],
  tabs: [
    tab("https://www.reddit.com/", "Reddit", { pinned: true, zenWorkspace: "S1", groupId: "F1", zenSyncId: "sync-1" }),
    tab("https://drive.google.com/", "My Drive", { pinned: true, zenEssential: true, zenWorkspace: null }),
  ],
};

test("buildTabEntries lists essentials before pinned", () => {
  const entries = buildTabEntries(session);
  assert.deepEqual(
    plain(entries.map((e) => e.kind)),
    ["essential", "pinned"],
  );
  const pinned = entries[1];
  assert.equal(pinned.space, "Health&Game");
  assert.equal(pinned.folder, "Social Media");
  assert.equal(pinned.url, "https://www.reddit.com/");
  assert.equal(pinned.title, "Reddit");
  assert.equal(pinned.id, "sync-1");
  assert.equal(entries[0].space, undefined);
});

test("buildTabEntries skips about: pages and tabs without a current URL", () => {
  const entries = buildTabEntries({
    tabs: [
      tab("about:blank", undefined, { pinned: true }),
      { entries: [], pinned: true },
      tab("https://ok.example/", "OK", { pinned: true }),
      tab("https://regular.example/", "Regular"),
    ],
  });
  assert.deepEqual(
    plain(entries.map((e) => e.url)),
    ["https://ok.example/"],
  );
});

test("currentEntry uses index-1 and falls back to the last entry", () => {
  const entries = [
    { url: "https://a/", title: "A" },
    { url: "https://b/", title: "B" },
    { url: "https://c/", title: "C" },
  ];
  assert.equal(currentEntry({ entries, index: 2 }).url, "https://b/");
  assert.equal(currentEntry({ entries }).url, "https://c/");
  assert.equal(currentEntry({ entries, index: 99 }).url, "https://c/");
  assert.equal(currentEntry({ entries: [] }), undefined);
});

test("buildTabEntries tolerates an unknown workspace uuid and a missing folder", () => {
  const entries = buildTabEntries({
    spaces: [],
    folders: [],
    tabs: [tab("https://x.example/", "X", { pinned: true, zenWorkspace: "GONE", groupId: "NOPE" })],
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].space, undefined);
  assert.equal(entries[0].folder, undefined);
});

test("dedupeHistory hides rows whose URL equals a tab URL exactly", () => {
  const tabs = [{ id: "1", kind: "pinned", title: "X", url: "https://x.com/" }];
  const history = [
    { id: 1, url: "https://x.com/", title: "X", lastVisited: new Date(0) },
    { id: 2, url: "https://x.com", title: "X no slash", lastVisited: new Date(0) },
  ];
  assert.deepEqual(
    dedupeHistory(history, tabs).map((h) => h.id),
    [2],
  );
});

test("matchesQuery requires every term, case-insensitively, across title, url, space and folder", () => {
  const entry = buildTabEntries(session)[1];
  assert.equal(matchesQuery(entry, "reddit game"), true);
  assert.equal(matchesQuery(entry, "SOCIAL media"), true);
  assert.equal(matchesQuery(entry, "reddit zzz"), false);
  assert.equal(matchesQuery(entry, ""), true);
  assert.equal(matchesQuery(entry, undefined), true);
});

test("hasPrefixCollision is true only when another tab URL extends this URL", () => {
  const short = { id: "1", kind: "essential", title: "YouTube", url: "https://www.youtube.com/" };
  const long = { id: "2", kind: "pinned", title: "Video", url: "https://www.youtube.com/watch?v=1" };
  const twin = { id: "3", kind: "pinned", title: "YouTube again", url: "https://www.youtube.com/" };
  assert.equal(hasPrefixCollision(short, [short, long]), true);
  assert.equal(hasPrefixCollision(long, [short, long]), false);
  assert.equal(hasPrefixCollision(short, [short, twin]), false);
});

test("buildOpenTabEntries lists only regular tabs, skipping pinned, Essentials and about: pages", () => {
  const entries = buildOpenTabEntries(
    [
      tab("https://regular.example/", "Regular"),
      tab("https://pinned.example/", "Pinned", { pinned: true }),
      tab("https://essential.example/", "Essential", { pinned: true, zenEssential: true }),
      tab("about:blank", "about:blank"),
      { entries: [] },
    ],
    session,
  );
  assert.deepEqual(
    plain(entries.map((e) => [e.kind, e.url])),
    [["open", "https://regular.example/"]],
  );
});

test("buildOpenTabEntries labels each tab with its space and folder, tolerating unknown ones", () => {
  const entries = buildOpenTabEntries(
    [
      tab("https://a.example/", "A", { zenWorkspace: "S1", groupId: "F1", zenSyncId: "sync-a" }),
      tab("https://b.example/", "B", { zenWorkspace: "GONE", groupId: "NOPE" }),
    ],
    session,
  );
  const a = entries.find((e) => e.url === "https://a.example/");
  const b = entries.find((e) => e.url === "https://b.example/");
  assert.equal(a.space, "Health&Game");
  assert.equal(a.folder, "Social Media");
  assert.equal(a.id, "sync-a");
  assert.equal(b.space, undefined);
  assert.equal(b.folder, undefined);
});

test("buildOpenTabEntries puts the most recently used tab first", () => {
  const entries = buildOpenTabEntries(
    [
      tab("https://old.example/", "Old", { lastAccessed: 1000 }),
      tab("https://new.example/", "New", { lastAccessed: 3000 }),
      tab("https://unknown.example/", "No timestamp"),
      tab("https://mid.example/", "Mid", { lastAccessed: 2000 }),
    ],
    session,
  );
  assert.deepEqual(
    plain(entries.map((e) => e.url)),
    ["https://new.example/", "https://mid.example/", "https://old.example/", "https://unknown.example/"],
  );
});

test("hasPrefixCollision also covers open tabs", () => {
  const pinned = { id: "1", kind: "pinned", title: "Site", url: "https://site.example/" };
  const open = { id: "2", kind: "open", title: "Page", url: "https://site.example/page" };
  assert.equal(hasPrefixCollision(pinned, [pinned, open]), true);
});

test("tabLabel names the source of each tab", () => {
  assert.equal(tabLabel({ id: "1", kind: "essential", title: "t", url: "u" }), "Essentials");
  assert.equal(
    tabLabel({ id: "1", kind: "pinned", title: "t", url: "u", space: "Health&Game", folder: "Social Media" }),
    "Health&Game / Social Media",
  );
  assert.equal(tabLabel({ id: "1", kind: "pinned", title: "t", url: "u", space: "Health&Game" }), "Health&Game");
  assert.equal(tabLabel({ id: "1", kind: "pinned", title: "t", url: "u" }), "Unknown space");
});
