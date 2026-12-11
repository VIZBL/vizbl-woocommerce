# Vizbl for WooCommerce

The source of the [Vizbl](https://vizbl.com) plugin for WooCommerce, published on wordpress.org as **Vizbl** (`vizbl-button`).

Vizbl adds a button to WooCommerce product pages that shows the product in 3D and AR, in a photo of the shopper's room at real size (wall art, rugs, flooring), or tried on with AI.

## What is here

| Folder | What it is |
| --- | --- |
| `plugin/vizbl-button` | The WordPress plugin: PHP, the block, `readme.txt` |
| `packages/merchant-admin` | The plugin's admin screens (React), built into `plugin/vizbl-button/assets/admin` |
| `packages/runtime` | The storefront script, built into `plugin/vizbl-button/assets/storefront.js` |
| `packages/admin-api`, `packages/app-id`, `packages/template` | Code the two above share |
| `plugin/wporg-assets` | Icons for the wordpress.org listing |

The JavaScript in the plugin's `assets` folder is built from these sources. Nothing else goes into it.

## Build

Node.js 22.6 or later and pnpm 11:

```bash
pnpm install
pnpm build
```

The plugin comes out as `dist/vizbl-button.zip`.

## Support

Help: https://vizbl.com/helpcenter. Terms: https://vizbl.com/legal/terms-of-use. Privacy: https://vizbl.com/legal/privacy-policy.

## License

GPL-2.0-or-later. © VIZBL Systems.
