import {
  Action,
  ActionPanel,
  closeMainWindow,
  getPreferenceValues,
  Icon,
  open,
  popToRoot,
  showHUD,
} from "@raycast/api";
import { HistoryEntry, Shortcut, TabEntry, WorkspaceEntry } from "../interfaces";
import { SEARCH_ENGINE } from "../constants";
import { runShortcut, openNewTab, newTabPowerShellScript, openUrlPowerShellScript, jumpToTab } from "../actions";
import { hudMessageForError, hudMessageForResult } from "../util/jump";
import { platform } from "os";
import { runPowerShellScript } from "@raycast/utils";

export class ZenActions {
  public static NewTab = NewTabAction;
  public static HistoryItem = HistoryItemAction;
  public static TabItem = TabItemAction;
  public static WorkspaceItem = WorkspaceItemAction;
}

function NewTabAction({ query }: { query?: string }) {
  return (
    <ActionPanel title="New Tab">
      <Action
        title="Open with Zen"
        onAction={async () => {
          const searchUrlPrefix = SEARCH_ENGINE[getPreferenceValues().searchEngine.toLowerCase()];
          if (!searchUrlPrefix) {
            if (platform() === "win32") {
              await runPowerShellScript(newTabPowerShellScript(query));
            } else {
              // Raycast's open() rejects bare search terms, so paste the query
              // into Zen's new-tab address bar and let Zen resolve it.
              await openNewTab(query ?? "");
            }
            await popToRoot();
            await closeMainWindow();
            return;
          }
          // Encoded, so &, # and + in the query stay part of the search term.
          const url = `${searchUrlPrefix}${encodeURIComponent(query ?? "")}`;
          if (platform() === "win32") {
            await runPowerShellScript(openUrlPowerShellScript(url));
          } else {
            open(url, "zen");
          }
        }}
      />
    </ActionPanel>
  );
}

function HistoryItemAction({ entry: { title, url } }: { entry: HistoryEntry }) {
  return (
    <ActionPanel title={title}>
      <Action
        title="Open with Zen"
        onAction={async () => {
          if (platform() === "win32") {
            await runPowerShellScript(openUrlPowerShellScript(url));
          } else {
            open(url, "zen");
          }
        }}
      />
      <Action.OpenInBrowser title="Open in Default Browser" url={url} shortcut={{ modifiers: ["opt"], key: "enter" }} />
      <Action.CopyToClipboard title="Copy URL" content={url} shortcut={{ modifiers: ["cmd", "shift"], key: "c" }} />
    </ActionPanel>
  );
}

function TabItemAction({ entry }: { entry: TabEntry }) {
  const isWindows = platform() === "win32";
  return (
    <ActionPanel title={entry.title}>
      {isWindows ? (
        <Action
          title="Open with Zen"
          onAction={async () => {
            await runPowerShellScript(openUrlPowerShellScript(entry.url));
          }}
        />
      ) : (
        <Action
          title="Switch to Tab"
          icon={Icon.ArrowRight}
          onAction={async () => {
            // Close Raycast first so Zen can become the frontmost app, then report the outcome in a HUD
            // (a toast would be hidden once the window is closed).
            await closeMainWindow();
            try {
              await showHUD(hudMessageForResult(await jumpToTab(entry)));
            } catch (e) {
              await showHUD(hudMessageForError(e));
            }
          }}
        />
      )}
      <Action.OpenInBrowser
        title="Open in Default Browser"
        url={entry.url}
        shortcut={{ modifiers: ["opt"], key: "enter" }}
      />
      <Action.CopyToClipboard
        title="Copy URL"
        content={entry.url}
        shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
      />
    </ActionPanel>
  );
}

function WorkspaceItemAction(props: { workspace: WorkspaceEntry }) {
  return (
    <ActionPanel title={props.workspace.name}>
      {props.workspace.shortcut && <ZenGoToWorkspace workspace={props.workspace} />}
      <Action.Open title="Change Shortcut in Keyboard Shortcuts" target={"about:preferences"} application={"Zen"} />
    </ActionPanel>
  );
}

function ZenGoToWorkspace(props: { workspace: WorkspaceEntry }) {
  return (
    <Action
      title="Open Workspace"
      icon={Icon.AppWindowSidebarLeft}
      onAction={async () => {
        await runShortcut(props.workspace.shortcut as Shortcut);
        popToRoot();
        closeMainWindow();
      }}
    />
  );
}
