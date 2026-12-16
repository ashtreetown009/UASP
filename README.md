# UASP (User Availability Search Plugin) for Endcord, experimental

Searches usernames on Discord and tells you which look free. Open it with `/us`, `/user-search`,
or Endcord > Plugins > UASP > Settings.

## Search modes
- **In order**: every name of the lengths you pick (aaa, aab, ...)
- **Random**: the same names, each once, in random order (whf, 9gy, ...)
- **Words**: a built in word list plus your own words

For In order and Random you choose the characters (a-z, a-z 0-9, or also _ and .) and the lengths (2, 3, 4).
Progress is saved per set, so you can stop and continue later.

Tap **Check** to check the name on screen. Names that come back available are saved under **Found**.

## Auto-run (off by default)
Checks names on a timer. Discord can see this and it can get the account limited or banned, so turning it on
shows a warning you must accept. It stops by itself on a rate limit, after 3 errors in a row, or after the number
of checks you pick.

## Install
1. In Endcord open **Settings > Endcord > Plugins** and tap **+**.
2. Paste `https://raw.githubusercontent.com/Ashtreetown009/UASP/main/`
3. Enable the plugin and reload Endcord.

## Notes
- It uses Discord's own request module, so it never reads or sends your token.
- Checks are at least 4 seconds apart. Availability can change by the time you try to claim a name.
- After editing `index.js`, update `hash` in `manifest.json`: `sha256sum index.js`
