import { List } from "@raycast/api";
import { ReactElement, useState } from "react";
import { ZenListEntries } from "./components";
import { useAllTabs } from "./hooks/useAllTabs";

export default function Command(): ReactElement {
  const [searchText, setSearchText] = useState<string>();
  const { tabs, history, collisions, isLoading, errorView } = useAllTabs(searchText);

  if (errorView) {
    return errorView;
  }

  const open = tabs.filter((tab) => tab.kind === "open");
  const essentials = tabs.filter((tab) => tab.kind === "essential");
  const pinned = tabs.filter((tab) => tab.kind === "pinned");

  return (
    <List onSearchTextChange={setSearchText} isLoading={isLoading} filtering={false} throttle={true}>
      {open.length > 0 && (
        <List.Section title="Open Tabs">
          {open.map((tab) => (
            <ZenListEntries.TabEntry entry={tab} collision={collisions.has(tab.id)} key={tab.id} />
          ))}
        </List.Section>
      )}
      {essentials.length > 0 && (
        <List.Section title="Essentials">
          {essentials.map((tab) => (
            <ZenListEntries.TabEntry entry={tab} collision={collisions.has(tab.id)} key={tab.id} />
          ))}
        </List.Section>
      )}
      {pinned.length > 0 && (
        <List.Section title="Pinned">
          {pinned.map((tab) => (
            <ZenListEntries.TabEntry entry={tab} collision={collisions.has(tab.id)} key={tab.id} />
          ))}
        </List.Section>
      )}
      {history.length > 0 && (
        <List.Section title="History">
          {history.map((entry) => (
            <ZenListEntries.HistoryEntry entry={entry} key={entry.id} />
          ))}
        </List.Section>
      )}
    </List>
  );
}
