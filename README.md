# PriceWatchdog — Universal Price Drop & Restock Tracker

> Track product prices and stock availability on any online store with local price-history sparklines, restock notifications, and instant target drop alerts.

**Manifest V3 (`v1.0.0`)** · Local-First · Zero Login · Zero Tracking

![PriceWatchdog Preview](docs/preview.png)

## What It Can Do (Screenshots)

| 1. Auto-Detected Product Price | 2. Tracked Price Watchlist |
| :---: | :---: |
| ![1. Auto-Detected Product Price](docs/01-overview.png)<br>_Reads Schema.org / Open Graph price directly from product pages._ | ![2. Tracked Price Watchlist](docs/02-action.png)<br>_Stores items locally with target drop alerts & timestamp history._ |

| 3. Live Recheck & Exports | 4. Item Cleanup & Reset |
| :---: | :---: |
| ![3. Live Recheck & Exports](docs/03-controls.png)<br>_Checks live store prices directly inside Chrome and exports CSV/JSON._ | ![4. Item Cleanup & Reset](docs/04-result.png)<br>_Remove watched products cleanly anytime._ |

## Overview
Watch any product page across stores with local price-history sparklines and target drop alerts. Built using `Toolbar Action Popup, Background Service Worker` with `chrome.storage.local` persistence and zero external dependencies.

## Features
- Auto-detects product title, currency, price, and stock availability from JSON-LD (`@graph`, `offers`, `lowPrice`), OpenGraph/Twitter meta tags, `[itemprop="price"]`, Amazon, Shopify, and WooCommerce selectors (with European comma-decimal support)
- Scheduled background checks (`1h`, `6h`, `12h`, or `24h`) via `chrome.alarms` + startup refresh
- Price Drop Alerts & Restock Alerts (`Out of Stock` → `In Stock`) with clickable notifications that open the product page
- Inline target price editing, local SVG price-history sparklines, and Clear History / Clear All Watchlist controls
- 100% local privacy — zero affiliate hijacking or coupon spam
- CSV/JSON watchlist export

## Reset & Data Controls
Dedicated recovery and reset actions are built into the UI so you can clear state cleanly at any point:

- `Clear History`
- `Clear All`

## Permissions & Privacy
**Permissions declared in `manifest.json`:** `storage, alarms, notifications, activeTab, scripting`

- **`storage`**: Persists user preferences, rules, and local data inside `chrome.storage` without external servers.
- **`alarms`**: Schedules periodic background timers and non-blocking reminders cleanly under Manifest V3.
- **`notifications`**: Displays local desktop reminder notifications with interactive action buttons.
- **`activeTab`**: Grants temporary access to the currently active tab solely upon explicit toolbar or shortcut invocation.
- **`scripting`**: Injects local styles or reader/helper scripts into pages when requested.

- **Host access (`<all_urls>`)**: Used solely for local DOM integration without sending page data off-device.

All data stays inside your browser profile. See [PRIVACY.md](PRIVACY.md).

## Install Locally (Developer Mode)
1. Clone or download this repository:
   ```bash
   git clone https://github.com/parthwagh9999/pricewatchdog.git
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the cloned `pricewatchdog` folder.

## Project Structure
```text
pricewatchdog/
.gitignore
LICENSE.md
PRIVACY.md
README.md
background.js
manifest.json
docs/
  preview.png
  01-overview.png
  02-action.png
  03-controls.png
  04-result.png
icons/
  icon128.png
  icon16.png
  icon48.png
popup/
  popup.css
  popup.html
  popup.js
```

## License
Source-Available for **Personal, Non-Commercial Use Only**. See [LICENSE.md](LICENSE.md).
