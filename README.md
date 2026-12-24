# CarryHome (working name)

Compares Apple and DJI prices in Japan, Indonesia, China, Malaysia, Dubai (UAE), Thailand and Vietnam.
It can also show the estimated saving for buyers who live in India or the US. US buyers can compare
Indian prices too. No packages to install, just Node 22 or newer and curl.

## Commands (run from this folder)

| Task | Command |
|---|---|
| Update prices and exchange rates | `node scripts/update-prices.mjs` |
| Update one model, or a whole family | `node scripts/update-prices.mjs --only iphone-17-256` (or `iphone-17`) |
| Run the tests | `node --test scripts/test.mjs` |
| Open the site on this computer | `node scripts/serve.mjs`, then http://localhost:4173 |

To publish, upload only the `public` folder to a static host. Prices do **not** update by themselves:
the update command must be scheduled, and the new `public/data/prices.json` must be uploaded.

## How prices are checked

- The model code, barcode or exact product name must match, and so must the country's currency.
- Apple US can list carrier and unlocked prices under one code. If they differ, only the unlocked price
  is used. Offers marked used, open-box or refurbished are never used.
- Some shops are matched to the same model in another color. The site tells visitors colors can vary.
- Croma pages must also show the exact Apple model number. For shops with their own product codes,
  the product name must match as well where the shop's name is clear enough.
- iBox: uses the special price shoppers see (not cashback offers). Its data can say 0 stock while the
  page sells the item, so anything other than "in stock" is marked as not confirmed.
- Shops that refused automated requests on 30 Nov 2026 and are not used: K's Denki, Bic Camera,
  Sound House, B&H, Adorama, Sweetwater, Carrefour UAE, Sharaf DG, Phong Vu, Advice, imastudent. Use an approved feed instead.
- The same on 24 Dec 2026: BaNANA, Studio7, Power Buy, Mercular, .life, Harvey Norman Malaysia, TMT and Senheng's
  product data. Shopee's search page gave no prices without its app code. The site links to some of these
  under "Not compared here". For live Shopee prices, apply for Shopee's affiliate API.
  Until then, visitors can type in the Shopee price they see. It stays in their browser and expires after 72 hours.
- Placeholder prices are left out: a price must be between 40% and 250% of the middle price of the other
  shops (when there are at least two). On 30 Nov 2026, DJI China listed two Mavic 4 Pro combos at 99,999.
- A price that changes by more than 40% is not accepted until someone checks it.
- If a source fails, its last price keeps its original date. Prices older than 72 hours, and items
  known to be out of stock, are shown but never used as the lowest price.
- The updater waits between requests and stops using a site for that run after HTTP 401, 403 or 429.
  Do not add ways around blocks. Before launch, check each shop's terms. Approved affiliate or
  product feeds are the better long-term source.

## Add a product or shop

Add it to `scripts/catalog.mjs`, then run the updater and tests. Use a full model code or barcode,
and never match a product by a similar name.

For a shop that cannot be read automatically, add a price you checked yourself to `manual-prices.json`,
then run the updater. It also expires after 72 hours:

```json
[{ "product": "iphone-17-256", "country": "id", "store": "Shop name", "price": 1, "currency": "IDR",
   "url": "https://example.com/exact-product", "inStock": true, "checkedAt": "2026-11-30T09:00:00+05:30" }]
```

## Shops with a full product list

`scripts/shop-feeds.mjs` lists shops that publish all their products with Apple's codes or barcodes: Switch and
Urban Republic (Malaysia) and iStudio by SPVi (Thailand). Every model is looked up by its exact code, so new models
need no work. DirectD (Malaysia) and BIG Camera (Thailand) have no DJI barcodes, so their DJI combos must have
exactly the same full name as ours ("DJI Mini 5 Pro Fly More Combo (DJI RC 2)"). Watches have no code here, so they are not matched. On 24 Dec 2026 Urban Republic showed
its Apple and DJI items as sold out online, so its prices are shown but never used as the lowest.

## Apple models

- **iPhone, iPad, Watch, AirPods, Apple TV, HomePod, HomeView, Vision Pro and displays:** the pages are
  listed in `scripts/apple-ranges.mjs`. Each page covers a whole range, so a model Apple adds to a listed
  page appears after the next update. For a new product line, such as a new iPhone, add its page address.
- **Macs:** when Apple releases new Macs, run `node scripts/find-macs.mjs`, then update prices. It finds
  every standard model on Apple's US store. Custom-built Macs have no standard code, so they are left out.
- Models are matched by Apple's full model name, or the exact code for Macs. If a name doesn't show the
  generation, the code must match the US one too. iPhone codes vary by country.
- Colors are combined only when they have the same price.
- Watch prices are with the cheapest band. Hermes watches, accessories and refurbished items are left out.
- Apple has no online store in Indonesia, so most added models have no price there.

- Some countries sell a Mac version only built to order. Its price is used when Apple's page shows the same memory
  and storage, and the site says "Built to order". Vietnam's two such MacBook Air pages are in `VN_CUSTOM`.

## DJI models

- `scripts/dji-ranges.mjs` lists the drones and cameras. DJI's official stores in Japan, China, Malaysia
  and Thailand are matched by each combo's barcode, so translated names don't matter. A new combo of a
  listed product is added automatically if Malaysia or Thailand sells it. To add a new product, add its
  page name there.
- If another shop's page has a barcode, it must match. Doran's Mic Mini 2 page has the older Mic Mini's
  barcode, and its Neo 2 "Drone Only" page has another combo's, so neither is used.
- The Avata 360 has different barcodes in Japan and China for the same named combos. The checked pairs
  are in `DJI_ALIASES`, and the site warns that drones can differ by country.
- To update only DJI: `node scripts/update-prices.mjs --only dji`

## Choosing a version

`scripts/choices.mjs` splits each version into labeled choices, such as Storage, Connection, Combo and
Controller. If labels can't tell every version apart, the page shows one Version choice instead. The
same versions are also in the bar at the top of the page, which stays on screen.

## Sizes

A size that other shops also sell is its own entry in `scripts/catalog.mjs`, with its own exact codes. Entries with the same
`family` share one product card, and `option` is the size shown on its button. Only add sizes that are
really sold. After adding one, run the updater and tests.

## Home country

The "Where do you live?" menu has India, United States and Another country. The first choice is a guess
from the browser's time zone and language. There is no location request or IP lookup. The guess can be
wrong, for example for travellers, so visitors can change it and their choice is saved in their browser.

## US savings

- Saving = lowest current US price + sales tax - (price abroad + card fee + duty + other costs).
- US shops list prices without sales tax. Visitors enter their own rate, because it depends on where
  they live. Until then, savings say "before US sales tax".
- Duty is worked out only above $800, and only after the visitor enters a rate. There is no default
  rate. Some trips have a $200 or $1,600 limit, and visitors to the US have different rules.
- Only Apple's US store is checked, so savings can look too big. Best Buy's pages opened once, then timed
  out, so it is not used. On 30 Nov 2026 it sold the silver 24GB/1TB MacBook Air for $1,499, when Apple
  charged $1,799. Add US shops through approved feeds before promoting US savings.
- DJI: no US saving or recommended shop is shown for any DJI product until that model's FCC status is
  confirmed. DJI's US store sent requests to a login page, so its prices are not used.

Rules: [US Customs](https://www.cbp.gov/travel/us-citizens/know-before-you-go/what-expect-when-you-return),
[19 CFR 148.33](https://www.law.cornell.edu/cfr/text/19/148.33),
[FCC questions and answers](https://www.fcc.gov/covered-list-faqs-uas-and-uas-critical-components).

## India savings

- Saving = lowest current India price - (price abroad + card fee + duty + other costs).
- Laptops: the site assumes one new laptop, carried by a passenger aged 18 or over (not crew).
- Other items: duty is worked out only above ₹75,000, and only after the visitor enters a rate. Sources
  disagreed on the rate, so there is no default. The allowance covers all goods together and depends
  on the traveller. The site looks at one item only, so the real duty can be higher.
- Drones: no saving is shown. India's 2022 DGFT notification prohibits importing fully built foreign
  drones, with limited exceptions. How it applies to passenger baggage was not confirmed.
- Tourist tax refunds, bank offers and travel are not included automatically.

Rules: [Baggage Rules 2026](https://www.indiabudget.gov.in/doc/cen/cus1426.pdf),
[drone import ban](https://www.nishithdesai.com/default.aspx?id=5320). Review them regularly.
Exchange rates: [Exchange Rate API](https://www.exchangerate-api.com). Keep the credit link on the site.

## Run with Docker (for example on a Hostinger VPS)

`docker-compose.yml` runs two containers that share the prices file:

| Container | What it does |
|---|---|
| `web` | Serves the site with nginx on port 8080 (set `PORT` to change it) |
| `updater` | Runs `scripts/schedule.mjs`, which updates prices every 24 hours (set `UPDATE_HOURS`, minimum 6) |

On a server with Docker:

```bash
git clone https://github.com/santoshkr23/price-compare.git
cd price-compare
docker compose up -d --build
docker compose logs -f updater   # watch an update
```

Hostinger: in hPanel, open the VPS, then Docker Manager, and deploy this repository's
`docker-compose.yml`. The repository is private, so Hostinger needs access to it. Point your domain
at the VPS and add HTTPS (for example with a reverse proxy) before sharing the address.

- On the first start, the prices in the image are copied into the `prices` volume. Later updates are
  kept in that volume, so rebuilding the containers doesn't lose them.
- If prices are older than `UPDATE_HOURS` when the updater starts, it updates straight away. After a
  failed update it tries again in 6 hours, and the last prices stay on the site.
- Shops are more likely to block requests from a data center. The updater won't work around blocks,
  so check the logs after the first update.
- The site is public once it's online. Check the exchange rate provider's terms and each shop's terms
  first.
