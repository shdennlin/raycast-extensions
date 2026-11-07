# Zen Browser

Search and open Zen Browser tabs from search query, opened tabs, bookmarks and history.

I just copied the Mozilla Firefox extension of crisboarna and adjusted it to fit Zen Browser, so all the credit goes to that extension.

New Tab search can be configured to search from the following sources:
- Browser Default (default, uses Zen's configured default search engine)
- Google
- DuckDuckGo
- Bing
- Brave
- Baidu
- Qwant
- Kagi

## Search All Tabs

Search your open tabs, your Essentials, your pinned tabs from every space and your history in one list, then jump to a tab. Results are grouped in that order: Open Tabs (most recently used first), Essentials, Pinned, History.

- On macOS, choosing an open, Essential or pinned tab types `% ` and its URL into Zen's address bar (Zen's "Switch to Tab" search) and confirms the first match. Zen switches to the tab's space by itself.
- This sends keystrokes, so Raycast needs **Automation (System Events)** and **Accessibility** permission under System Settings → Privacy & Security. The command only types while Zen is the frontmost app, and shows a message if the jump could not be confirmed.
- The jump finds the tab by URL. If another open tab's URL starts with the same address (for example another page on the same site), Zen may switch to that one instead; those rows show a warning icon.
- On Windows, choosing a tab opens its URL.

Limitations (due to limited AppleScript support in Firefox-based browsers):
- When searching open tabs, the session file is read and parsed to get the list of open tabs. This means that the list of open tabs will not be updated until the session file is updated. This is done by Firefox-based browsers when it checkpoints itself or when Zen is closed.
- Selecting an open tab will result in cycling through open tabs until desired tab. This is due to the fact that AppleScript does not support opening a specific tab in Zen.
