import { ReactElement, useMemo } from "react";
import { NotInstalledError, UnknownError } from "../components";
import { HistoryEntry, TabEntry } from "../interfaces";
import { readZenOpenTabs, readZenSession } from "../util";
import { buildOpenTabEntries, buildTabEntries, dedupeHistory, hasPrefixCollision, matchesQuery } from "../util/tabs";
import { useHistorySearch } from "./useHistorySearch";

type LoadedTabs = { all: TabEntry[]; collisions: Set<string>; errorView?: ReactElement };

// The session file is read once per command launch, not on every keystroke.
function loadTabs(): LoadedTabs {
  try {
    const session = readZenSession();
    // The live session store can be mid-write or unreadable; pinned tabs and history still work without it.
    let open: TabEntry[] = [];
    try {
      open = buildOpenTabEntries(readZenOpenTabs(), session);
    } catch {
      open = [];
    }
    const all = [...open, ...buildTabEntries(session)];
    const collisions = new Set(all.filter((tab) => hasPrefixCollision(tab, all)).map((tab) => tab.id));
    return { all, collisions };
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
    const message = e instanceof Error ? e.message : String(e);
    return {
      all: [],
      collisions: new Set(),
      errorView: missing ? <NotInstalledError /> : <UnknownError message={message} />,
    };
  }
}

export function useAllTabs(query: string | undefined): {
  tabs: TabEntry[];
  history: HistoryEntry[];
  collisions: Set<string>;
  isLoading: boolean;
  errorView?: ReactElement;
} {
  const loaded = useMemo(loadTabs, []);
  const historyResult = useHistorySearch(query);

  return {
    tabs: loaded.all.filter((tab) => matchesQuery(tab, query)),
    history: dedupeHistory(historyResult.data ?? [], loaded.all),
    collisions: loaded.collisions,
    isLoading: historyResult.isLoading,
    errorView: loaded.errorView ?? historyResult.errorView,
  };
}
