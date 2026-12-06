# DineMatch

DineMatch is a static restaurant-discovery frontend with browser-only account creation and sign-in. Continue opens sign-in; accounts and salted password hashes are stored in this browser, and login checks those local records. There is no backend or hosted user database, so accounts do not sync across devices and can be lost when browser storage is cleared. This client-side account system is not suitable for sensitive or production use. Password reset emails cannot be sent without a backend. Restaurant records, locations, and food categories are static JSON files under `data/`; `js/database.js` is only a client-side JSON loader, not a connected database. The welcome cover, menu photos, and locally hosted illustrative restaurant-setting photos are under `assets/images/`; photo reuse terms and source links are listed in [image-credits.html](./image-credits.html).

Some restaurant names, addresses, and prices are synthetic or unverified examples. Illustrative setting photos are not photos of the specific listed venues. Baskets and orders are not sent to restaurants or saved to a server; they exist temporarily in the current session.

## Local development

Install Node.js 22 or newer, then run:

```powershell
npm install
npm run dev
```

Open `http://localhost:8888/`, or double-click [`start-dinematch.cmd`](./start-dinematch.cmd). No `.env` file, database credentials, or account-service setup is required.

## Build and deploy

```powershell
npm test
npm run build
```

The build creates the static `dist/` directory. Deploy that directory to Netlify or another static host; there are no Functions or separate server to configure.
Only runtime data and photo credits are copied into `dist/`; test reports and archived data snapshots remain in the source project.

For GitHub Pages, set the repository's Pages source to **GitHub Actions**. The workflow in `.github/workflows/pages.yml` builds and deploys `dist/` on pushes to `main`. The hosted site is public; publishing from a private repository requires an eligible GitHub plan.

## Restaurant data

- Add or edit restaurant records in `data/restaurants.json`.
- Keep each record's `location.cityId`, `location.neighbourhood`, and `location.neighbourhoodId` aligned with `data/locations.json`.
- Keep category IDs aligned with `data/food-categories.json`.
- Set `dataStatus` to `verified`, `unverified`, or `synthetic` and keep its display label accurate.
- Store confirmed dish prices as numeric Ghana cedi amounts. Use `null` with `priceStatus: "requires-verification"` when a price is not confirmed.
- Use `categoryId: null` with `categoryStatus: "requires-verification"` when a dish category is not verified. Unverified category assignments are excluded from category matches.
- Leave unknown addresses, ratings, review counts, images, opening hours, and coordinates unset or `null` and mark their relevant status as requiring verification. Do not use neighborhood map centers as restaurant GPS coordinates.
- Only add restaurant-specific photos when the exact venue image and its hosting rights are verified. Otherwise, use a unique, locally hosted representative restaurant-setting photo and credit its source and license on the image credits page.
- Multiple food categories belong on menu items; do not duplicate a restaurant to represent multiple categories.

Restaurant matching filters on a meal's own numeric price, not the restaurant's general price range. The **Refresh** button reloads the three JSON datasets.
# DineMatch
