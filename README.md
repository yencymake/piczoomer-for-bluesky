# PicZoomer - Image Zoom for Bluesky

PicZoomer adds smooth mouse-wheel and trackpad zooming, drag-to-pan controls, keyboard shortcuts, and a live zoom indicator to images opened in the [Bluesky](https://bsky.app/) web lightbox.

![PicZoomer preview](store-assets/final/promotional/marquee-1400x560.png)

> PicZoomer is an independently developed third-party extension. It is not affiliated with, sponsored by, endorsed by, or officially connected to Bluesky Social PBC.

## Features

- Scroll the mouse wheel or use trackpad gestures to smoothly zoom around the pointer.
- Drag the image to explore magnified details without accidentally dismissing the lightbox.
- Double-click the image or press `0` / `R` to reset its scale and position.
- Press `+` / `-` to zoom in or out, with a subtle auto-fading zoom percentage HUD.
- Click the toolbar icon for quick control instructions and links.
- Localized in 8 languages covering major Bluesky communities (`en`, `ja`, `de`, `es`, `pt_BR`, `fr`, `ko`, `zh_CN`).

## Install

### Chrome Web Store

[![Available in the Chrome Web Store](https://developer.chrome.com/static/docs/webstore/branding/image/mPGKYBIR2uCP0ApchDXE.png)](https://chromewebstore.google.com/detail/ihcfdjhdfhifgjkjiiicimdhgoghhbpp)

Install PicZoomer from the [Chrome Web Store](https://chromewebstore.google.com/detail/ihcfdjhdfhifgjkjiiicimdhgoghhbpp).

Install note: PicZoomer is published on the Chrome Web Store, but Chrome Enhanced Safe Browsing may still show an extra warning while this publisher builds a trust record. PicZoomer runs only on `https://bsky.app/*`, requests no Chrome extension API permissions, and does not collect or transmit data.

### Developer Mode

1. Download and unzip the latest GitHub Release ZIP.
2. Open `chrome://extensions/` in Chrome.
3. Enable Developer mode.
4. Choose "Load unpacked" and select the unzipped extension folder.

## Privacy

PicZoomer does not collect, store, process, or transmit personal data.

- Runs only on `https://bsky.app/*`.
- Requests no Chrome extension API permissions.
- Contains no analytics, advertising, tracking, or remote code.

See [PRIVACY.md](PRIVACY.md) for the full privacy statement.

## Development

Requirements:

- Node.js
- Chrome or Chromium
- Playwright browser dependencies

Install dependencies and run tests:

```bash
npm ci
npx playwright install chromium
npm test
```

The tests run against local HTML fixtures, so they do not require a Bluesky account, network access, or a proxy.

## Package

```bash
npm run package
```

The script validates the Manifest, zero-permission policy, locale files, and release assets, then creates:

```text
release/piczoomer-v1.1.0.zip
```

The release package contains only the runtime files required by the extension: Manifest, content script, popup files, `_locales` translations, and standard icon sizes.

Raw Chrome Web Store listing source assets are kept out of the public repository.

## License

[MIT License](LICENSE)
