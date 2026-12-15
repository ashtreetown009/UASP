# Name Hunter (Endcord plugin, experimental)

Suggests usernames and checks whether they are free, one at a time, when you tap **Check**.

- **3 letters**: random three letter names (abc, qzx, ...)
- **3 chars**: random three character names with letters and numbers
- **Words**: a built in list of short, moody words
- **My list**: paste your own words, separated by spaces or commas

Names that come back available are saved under **Found** and can be copied with one tap.

## Install
1. In Endcord open **Settings > Endcord > Plugins** and tap **+**.
2. Paste `https://raw.githubusercontent.com/YOUR_GITHUB_NAME/YOUR_REPO/main/`
3. Enable the plugin and reload Endcord.
4. Type `/name-hunter` in any chat, or open the plugin's Settings.

## Notes
- It uses Discord's own request module, so it never reads or sends your token.
- There is intentionally no automatic loop. Checks are at least 4 seconds apart, and the plugin pauses itself if Discord rate limits you. Bulk username probing is what gets accounts flagged.
- A free name can be taken by the time you claim it.
- After editing `index.js`, update `hash` in `manifest.json`: `sha256sum index.js`
