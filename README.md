# Dark Mode Extensions for Chrome and Edge

Two small, free browser extensions for reading at night.

| | Extension | What it does |
|---|---|---|
| <img src="pdf-dark-mode/icons/48.png" width="32"> | **PDF Dark Mode** (v3.4.0) | Turns every PDF dark inside the browser's own PDF viewer. Text goes light, coloured diagrams keep their colours, and pens, highlighters and the eraser still work. |
| <img src="site-dark-mode/icons/48.png" width="32"> | **Site Dark Mode** (v2.1.4) | Makes every website dark by default, with a one-click switch to keep any site light. It rewrites each site's own colours, so photos, videos and logos look normal. |

Both work in **Google Chrome** and **Microsoft Edge**. You can install one or both.

## Download

Click the extension you want. The zip downloads straight away:

- [PDF Dark Mode v3.4.0](https://github.com/Hark1ie/dark-mode-extensions/raw/main/downloads/PDF-Dark-Mode-v3.4.0.zip)
- [Site Dark Mode v2.1.4](https://github.com/Hark1ie/dark-mode-extensions/raw/main/downloads/Site-Dark-Mode-v2.1.4.zip)

Unzip it somewhere you won't delete it, for example your Documents folder. The browser loads the extension from that folder, so keep it there.

## Install

The steps are the same for both extensions.

### Chrome

1. Open `chrome://extensions` in the address bar.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder (the one that contains `manifest.json`).
4. Click the puzzle icon in the toolbar and pin the extension.

### Edge

1. Open `edge://extensions` in the address bar.
2. Turn on **Developer mode** (left side, near the bottom).
3. Click **Load unpacked** and pick the unzipped folder (the one that contains `manifest.json`).
4. Click the puzzle icon in the toolbar and pin the extension.

### PDFs saved on your computer (PDF Dark Mode)

To darken PDFs opened from Downloads or File Explorer, the extension needs file access. Open the PDF Dark Mode popup and click **Allow**, then turn on **Allow access to file URLs** on the page that opens. A welcome page after install walks you through this too.

## Shortcuts

- **Alt+Shift+D**: turn PDF dark mode on or off
- **Alt+Shift+W**: turn dark mode on or off for the current site

## Updating

Download the new zip, replace the old folder's contents with the new files, then click **Reload** on the extension's card in `chrome://extensions` or `edge://extensions`.

## Limitations

- Developer mode stays on in your browser, since these aren't installed from a web store. Chrome may remind you about it when it starts; you can dismiss it.
- PDF Dark Mode works in the browser's built-in PDF viewer only, not in other PDF apps.
- Photos and scans inside a PDF are darkened along with the page. Press Alt+Shift+D for a quick look in their real colours.
- Site Dark Mode needs Chrome or Edge version 122 or newer.
- A few sites with unusual styling may still show odd colours. Use the popup switch to keep that site light.

## Feedback

Found a page that looks wrong or have an idea? [Open an issue](https://github.com/Hark1ie/dark-mode-extensions/issues) with a screenshot and the page's address.
