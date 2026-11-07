import type { HistoryEntry, SessionTab, TabEntry, ZenSession } from "../interfaces";

export function currentEntry(tab: SessionTab): { url: string; title: string } | undefined {
  const entries = tab.entries ?? [];
  const entry = entries[(tab.index ?? entries.length) - 1] ?? entries.at(-1);
  if (!entry?.url) return undefined;
  return { url: entry.url, title: entry.title ?? "" };
}

export function buildTabEntries(session: ZenSession): TabEntry[] {
  const spaces = new Map((session.spaces ?? []).map((s) => [s.uuid, s.name]));
  const folders = new Map((session.folders ?? []).map((f) => [f.id, f.name]));

  const essentials: TabEntry[] = [];
  const pinned: TabEntry[] = [];

  (session.tabs ?? []).forEach((tab, position) => {
    const isEssential = tab.zenEssential === true;
    if (!isEssential && tab.pinned !== true) return;

    const current = currentEntry(tab);
    if (!current || current.url.startsWith("about:")) return;

    const kind = isEssential ? "essential" : "pinned";
    const entry: TabEntry = {
      id: tab.zenSyncId ?? `${kind}-${position}`,
      kind,
      title: current.title,
      url: current.url,
    };
    if (!isEssential) {
      entry.space = tab.zenWorkspace ? spaces.get(tab.zenWorkspace) : undefined;
      entry.folder = tab.groupId ? folders.get(tab.groupId) : undefined;
    }
    (isEssential ? essentials : pinned).push(entry);
  });

  return [...essentials, ...pinned];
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
