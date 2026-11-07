import type { HistoryEntry, SessionTab, TabEntry, TabKind, ZenSession } from "../interfaces";

export function currentEntry(tab: SessionTab): { url: string; title: string } | undefined {
  const entries = tab.entries ?? [];
  const entry = entries[(tab.index ?? entries.length) - 1] ?? entries.at(-1);
  if (!entry?.url) return undefined;
  return { url: entry.url, title: entry.title ?? "" };
}

function lookups(session: ZenSession) {
  return {
    spaces: new Map((session.spaces ?? []).map((s) => [s.uuid, s.name])),
    folders: new Map((session.folders ?? []).map((f) => [f.id, f.name])),
  };
}

// Essentials belong to every space, so only pinned and open tabs carry a space and folder.
function toEntry(tab: SessionTab, kind: TabKind, position: number, session: ZenSession): TabEntry | undefined {
  const current = currentEntry(tab);
  if (!current || current.url.startsWith("about:")) return undefined;

  const entry: TabEntry = { id: tab.zenSyncId ?? `${kind}-${position}`, kind, title: current.title, url: current.url };
  if (kind !== "essential") {
    const { spaces, folders } = lookups(session);
    entry.space = tab.zenWorkspace ? spaces.get(tab.zenWorkspace) : undefined;
    entry.folder = tab.groupId ? folders.get(tab.groupId) : undefined;
  }
  return entry;
}

export function buildTabEntries(session: ZenSession): TabEntry[] {
  const essentials: TabEntry[] = [];
  const pinned: TabEntry[] = [];

  (session.tabs ?? []).forEach((tab, position) => {
    const isEssential = tab.zenEssential === true;
    if (!isEssential && tab.pinned !== true) return;

    const entry = toEntry(tab, isEssential ? "essential" : "pinned", position, session);
    if (entry) (isEssential ? essentials : pinned).push(entry);
  });

  return [...essentials, ...pinned];
}

// Regular (non-pinned) tabs come from the live session store; the space and folder names
// still come from the Zen session file. The most recently used tab is listed first.
export function buildOpenTabEntries(openTabs: SessionTab[], session: ZenSession): TabEntry[] {
  return openTabs
    .map((tab, position) => ({ tab, position }))
    .filter(({ tab }) => tab.pinned !== true && tab.zenEssential !== true)
    .sort((a, b) => (b.tab.lastAccessed ?? 0) - (a.tab.lastAccessed ?? 0))
    .flatMap(({ tab, position }) => toEntry(tab, "open", position, session) ?? []);
}

export function dedupeHistory(history: HistoryEntry[], tabs: TabEntry[]): HistoryEntry[] {
  const tabUrls = new Set(tabs.map((t) => t.url));
  return history.filter((h) => !tabUrls.has(h.url));
}

export function matchesQuery(entry: TabEntry, query?: string): boolean {
  const terms = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [entry.title, entry.url, entry.space, entry.folder].join("\n").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function hasPrefixCollision(entry: TabEntry, all: TabEntry[]): boolean {
  return all.some((other) => other.url !== entry.url && other.url.startsWith(entry.url));
}

export function tabLabel(entry: TabEntry): string {
  if (entry.kind === "essential") return "Essentials";
  if (!entry.space) return "Unknown space";
  return entry.folder ? `${entry.space} / ${entry.folder}` : entry.space;
}
