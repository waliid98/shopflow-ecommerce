# AgriNova

AgriNova is a Moroccan agricultural storefront built with Laravel and React. It includes a responsive product catalog backed by MySQL and an account area secured with Laravel Sanctum.

## Features

- AgriNova storefront with a photographic hero, six agricultural Bento tiles, featured products, and a responsive navigation and account area.
- Public catalog with search, category filters, and server-side pagination.
- Registration, login, profile access, and logout with Sanctum bearer tokens. Logout revokes the token used for the request.
- Client and Admin roles. Public registration creates a Client account, and the Admin API route enforces a server-side authorization check.
- Persistent cart for signed-in users, with quantity updates, item removal, a navbar quantity counter, and stock validation.
- Checkout with saved Moroccan addresses, payment on delivery or Stripe Checkout in test mode, plus order confirmation, history, tracking, and cancellation of pending orders.
- Request validation, authentication rate limiting, and loading, error, and empty states in the storefront.
- Responsive administration at `/admin` with database-backed sales, inventory alerts, catalog management, order fulfillment, and customer histories.
- Verified product reviews with customer editing, moderation, public rating breakdowns, and rating filters in the catalog.

## Tech stack

| Layer | Tools |
| --- | --- |
| Backend | Laravel 13, PHP, Laravel Sanctum |
| Frontend | React 19, React Router, Vite, Axios, Lucide |
| Persistence | MySQL for local application data, SQLite in memory for Laravel tests |
| Verification | PHPUnit, ESLint, Vite production build, Playwright with an installed browser |

`backend/` contains the Laravel API, migrations, seeders, and tests. `frontend/` contains the React storefront.

## Local setup

Install PHP 8.4.1 or later for the locked dependencies, with `pdo_mysql` for the application and `pdo_sqlite` for tests. Use Composer 2, MySQL, and Node.js 24 LTS with npm.

```sh
git clone https://github.com/waliid98/shopflow-ecommerce.git
cd shopflow-ecommerce/backend
composer install
cp .env.example .env
php artisan key:generate
```

On PowerShell, use `Copy-Item .env.example .env` for the copy step. Create a local MySQL database named `shopflow_db` and set these values in `backend/.env` using your own database credentials.

```dotenv
APP_NAME=AgriNova
APP_URL=http://127.0.0.1:8000
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=shopflow_db
DB_USERNAME=your_mysql_user
DB_PASSWORD=your_mysql_password
```

Run the migrations, then load the AgriNova demo catalog into a local database.

```sh
php artisan migrate
php artisan db:seed --class=AgricultureDemoSeeder
php artisan serve --host=127.0.0.1 --port=8000
```

The AgriNova seeder adds six agricultural categories and one product per category with prices in MAD and local WebP images. Re-running it preserves existing categories, products, and their stock. The earlier demo seeders remain available independently.

For an existing installation, run `php artisan migrate` to apply any pending migrations. The cart migrations preserve existing users and catalog data. Signed-in users can add items from a product page and manage them at `/panier`.

From the project root in a second terminal, start React.

```sh
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`. The Vite development proxy sends `/api` requests to Laravel on port 8000. On Windows PowerShell, use `npm.cmd` if local policy blocks the npm PowerShell shim. In production, serve the frontend with SPA fallback routing and proxy `/api` to Laravel, or set `VITE_API_URL` at build time and configure the API for the frontend origin.

## API

Send `Accept: application/json` and use `Content-Type: application/json` for JSON request bodies. Authenticated requests use `Authorization: Bearer <token>`.

| Method and endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | API health check |
| `GET /api/categories` | Public | List categories and product counts |
| `GET /api/categories/{id}` | Public | Fetch a category and its products |
| `GET /api/products` | Public | Browse active products with optional `search`, `category_id`, and `page` parameters |
| `GET /api/products/{id}` | Public | Fetch an active product |
| `POST /api/register` | Public | Register with `name`, `email`, `password`, and `password_confirmation` |
| `POST /api/login` | Public | Sign in with `email` and `password` |
| `GET /api/user` | Authenticated | Read the current user and role |
| `POST /api/logout` | Authenticated | Revoke the presented token and return `204` |
| `GET /api/cart` | Authenticated | Read the current user's cart |
| `POST /api/cart/items` | Authenticated | Add `quantity` units of `product_id`, merging with an existing line |
| `PATCH /api/cart/items/{id}` | Authenticated | Replace a cart line's quantity with `quantity` |
| `DELETE /api/cart/items/{id}` | Authenticated | Remove the specified cart line |
| `DELETE /api/cart` | Authenticated | Remove all lines from the current user's cart |
| `GET /api/addresses` | Authenticated | List saved addresses |
| `POST /api/addresses` | Authenticated | Save an address |
| `PATCH /api/addresses/{id}` | Authenticated | Update supplied address fields |
| `DELETE /api/addresses/{id}` | Authenticated | Remove a saved address |
| `POST /api/orders` | Authenticated | Purchase the current cart with `address_id` and `idempotency_key` |
| `GET /api/orders` | Authenticated | List order summaries, 15 per page |
| `GET /api/orders/{id}` | Authenticated | Read the purchase snapshot and order lines |
| `PATCH /api/orders/{id}/cancel` | Authenticated | Cancel a pending order and restore stock |
| `GET /api/admin/user` | Admin | Read the current Admin profile |

Registration returns `201`, and login returns `200`. Both responses include `data.user`, `data.token`, and `data.token_type`. Common error responses include `401` for invalid credentials or missing authentication, `403` for insufficient permissions, `422` for validation failures, and `429` when the authentication rate limit is reached.

All cart endpoints return `200` with the updated or current cart in `data`. It contains `items`, `item_count` (the sum of all quantities), and `total`. Each line includes its own `id`, `quantity`, `subtotal`, and product details including current price, stock, image, and active status. Prices, subtotals, and totals are decimal strings in MAD based on current catalog prices. An empty cart returns `{"data":{"items":[],"item_count":0,"total":"0.00"}}`.

Send `product_id` and `quantity` as positive JSON integers, for example `{"product_id":8,"quantity":2}`. The API returns `422` for invalid quantities, unavailable products, or insufficient stock, and `404` for missing cart lines or lines owned by another user. Cart changes leave inventory counts intact. If stock falls or a product becomes inactive after it was added, its line remains visible and removable in the cart.

## Checkout and order rules

Run `php artisan migrate` from `backend/` on an existing installation. The two additive migrations create `addresses`, `orders`, and `order_items`.

- Shipping is free for this phase (`0.00 MAD`) and limited to Morocco. An address requires `recipient`, `phone`, `line1`, `city`, and a five-digit string `postal_code`. The optional `line2` stores delivery details. The order records the selected address and account email at checkout.
- Payment defaults to collection on delivery (`cash_on_delivery`). A configured sandbox also accepts `stripe_card`. The server calculates line totals and the subtotal from current product rows, adds the fixed shipping fee, and stores the result as decimal amounts in MAD. The checkout preview uses the cart estimate. The confirmation displays the amounts recorded by the server.
- `POST /api/orders` accepts a numeric `address_id` and a UUID `idempotency_key`. A new order returns `201`. Replaying the same key and address returns the original order with `200`, including after the address is edited or removed. Using the same key with a different address returns `409`. An empty cart or unavailable stock returns `422`. Orders and addresses belonging to another user return `404`.
- Checkout serializes against the same user's cart mutations and locks product rows in ID order. Order snapshots, stock deduction, and cart clearing commit together. Cancellation restores inventory in the same transaction as the status update. Order lines keep their historic names, quantities, and prices. Referenced products can be deactivated and are protected against physical deletion so inventory can still be restored.
- Orders start as `pending`. The customer views support `pending`, `confirmed`, `shipped`, `delivered`, and `cancelled`. The customer can only move a pending order to `cancelled`. An ineligible cancellation, including a repeat, returns `409`. Administrators manage fulfillment and have a separate transition policy.

The storefront exposes `/checkout`, `/commande/confirmation/:id`, `/mes-commandes`, and `/mes-commandes/:id` after sign-in.

## Administration

Apply migrations with `php artisan migrate` and use an existing account whose role was set to `admin` by a trusted operator through the application database. Registration always creates a client. The repository contains no administrator login or password. All `/api/admin/*` endpoints require a valid Sanctum session and the Laravel `access-admin` ability. The React navigation uses the same role policy.

| Method and endpoint | Purpose |
| --- | --- |
| `GET /api/admin/user` | Read the authenticated admin profile |
| `GET /api/admin/dashboard` | Metrics, 14 days of delivered sales in UTC, recent orders, inventory alerts, and top sellers |
| `GET /api/admin/products` | Search by name or slug and filter by category or stock with pagination |
| `POST /api/admin/products` | Create a product |
| `PATCH /api/admin/products/{id}` | Edit product details, image, or inventory |
| `DELETE /api/admin/products/{id}` | Archive a product and remove it from the public catalog |
| `GET /api/admin/categories` | Search categories with pagination and associated product counts |
| `POST /api/admin/categories` | Create a category |
| `PATCH /api/admin/categories/{id}` | Update a category |
| `DELETE /api/admin/categories/{id}` | Delete a category with no associated products |
| `GET /api/admin/orders` | Search by reference, customer name, or email and filter by status |
| `GET /api/admin/orders/{id}` | View the customer, shipping snapshot, lines, and totals |
| `PATCH /api/admin/orders/{id}/status` | Apply a permitted order transition |
| `GET /api/admin/customers` | Search and paginate client accounts |
| `GET /api/admin/customers/{id}` | View client statistics and paginated order history |

- Revenue and top sellers count delivered orders only. The chart groups orders by delivery date, using the update date for older delivered records without a delivery timestamp. Low stock is 1–5 units, and zero is reported separately.
- Upload JPEG, PNG or WebP (maximum 4 MiB, 5,000 × 5,000 pixels) as multipart form data. The browser sends multipart updates as POST with `_method=PATCH`. Files are stored on Laravel's public disk under random names and served through `GET /api/product-images/{file}`. Proxy that route along with the API in production. Set PHP upload and POST limits to accommodate the upload.
- Inventory edits submit `stock` and `expected_stock`. A concurrent change returns `409` and forces a refresh before retry. Product deletion archives the row and preserves its historical order lines. Categories with associated products, including archived products, return `409`.
- Valid admin transitions are `pending → confirmed → shipped → delivered` and `pending|confirmed → cancelled`. Invalid or repeated transitions return `409`. Checkout reserves stock once. Admin and customer cancellations use the same transactional restoration logic.

## Product reviews

Apply the additive `create_reviews_table` migration with `php artisan migrate`. Each client can leave one review for a product included in one of their delivered orders. The rating must be a JSON integer from 1 to 5, with a non-empty comment up to 2,000 characters. The database enforces one row per client and product. New and edited reviews start in `pending`; administrators can approve or reject the current version. Moderation and admin deletion require the current integer `revision`. An obsolete revision or duplicate submission returns `409`.

Only approved reviews contribute to the average, counts, distribution and minimum-rating filter. The public response shows the first part of the author's name and a verified purchase badge. Full customer details are available in the admin view only. Reviews of archived products can still be managed from the delivered order. Customer operations require Sanctum and affect only the current client's reviews. The admin routes share the existing Sanctum and role gate.

| Method and endpoint | Purpose |
| --- | --- |
| `GET /api/products?min_rating=4` | Filter the catalog by minimum approved rating |
| `GET /api/products/{product}/reviews` | Public rating summary and paginated reviews, with `sort=recent\|highest\|lowest` |
| `GET /api/products/{product}/review` | Read the signed-in client's eligibility and review |
| `POST /api/products/{product}/reviews` | Submit an eligible review for moderation |
| `PATCH /api/reviews/{id}` | Update the client's review and return it to moderation |
| `DELETE /api/reviews/{id}` | Remove the client's review |
| `GET /api/admin/reviews` | Paginated moderation queue with `search`, `status`, `rating` and overall statistics |
| `PATCH /api/admin/reviews/{id}/status` | Approve or reject a pending review using its revision |
| `DELETE /api/admin/reviews/{id}` | Remove a review using its revision |

The storefront offers reviews on product pages and delivered orders. The administration view is at `/admin/avis` and is linked from the dashboard's pending-review counter.

## Stripe Checkout (test mode)

Apply the additive migration with `php artisan migrate`. Set these variables in `backend/.env` using credentials from the **same Stripe test account**. The checked-in sample contains empty secrets.

| Variable | Use |
| --- | --- |
| `STRIPE_SECRET` | Test secret API key with the `sk_test_` prefix |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the test webhook endpoint or the local Stripe CLI listener |
| `STRIPE_FRONTEND_URL` | Frontend origin used for Checkout return routes |

The backend checks whether the account can charge and whether MAD is listed for its country before opening Checkout. Stripe validates the final charge capability and amount limits. The total in MAD is taken from the stored order and sent in minor units. The browser sends the method choice only. Live keys and live events are rejected. Card details stay on the hosted Stripe page. The application retains identifiers, amounts, statuses, dates and event IDs, without retaining webhook bodies. See Stripe's [currency reference](https://docs.stripe.com/currencies) and [Checkout Session API](https://docs.stripe.com/api/checkout/sessions/create).

| Method and endpoint | Purpose |
| --- | --- |
| `GET /api/payment-options` | Reports whether Stripe test credentials are configured |
| `POST /api/orders` | Optionally accepts `payment_method: stripe_card`; defaults to cash on delivery |
| `GET /api/orders/{id}/payment` | Reads the current owner's payment status |
| `POST /api/orders/{id}/payment/session` | Returns or reopens the same Stripe test Checkout Session |
| `POST /api/orders/{id}/payment/cancel` | Releases an unopened reservation or asks Stripe to expire an open session |
| `POST /api/stripe/webhook` | Accepts signed test events and applies each eligible event once |

The three order payment endpoints require Sanctum and ownership. Session and cancellation requests are rate limited. The webhook authenticates the raw request using `Stripe-Signature` and a five-minute timestamp tolerance. Register `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`, and `charge.refunded`. The callback URL is `/api/stripe/webhook`. The pages at `/paiement/:id/retour`, `/annulation`, and `/echec` all read the server's status. Only a signed event or an authenticated response from Stripe can show a confirmed payment. See [Stripe webhook verification](https://docs.stripe.com/webhooks/signature).

Each card order has one payment and one stable Stripe idempotency key. Its stock is reserved in the checkout transaction for up to one hour. A fresh session must be opened while at least 31 minutes remain. A card decline keeps an open session eligible for retry. Stock is restored once when Stripe confirms expiry or definitive failure, or when a customer cancels an unopened reservation. A full refund received from Stripe restores stock only for orders that have yet to ship. A refund after shipment changes the payment status and leaves the fulfillment and inventory history intact. Partial refunds do not change the payment status or restore stock. The application does not initiate refunds.

Run `php artisan schedule:work` locally, or schedule `php artisan schedule:run` every minute. The scheduler runs `php artisan payments:reconcile` every five minutes. An opened session needs a definitive result from Stripe before releasing stock. If the session creation response is lost, the reconciler replays the same request inside the Stripe idempotency retention window. If reconciliation still cannot prove the outcome, the order stays reserved for manual verification in the sandbox. Do not change the Stripe account or the frontend origin while uncertain reservations remain. Staff can fulfill card orders once Stripe confirms payment. Orders awaiting a full refund cannot be cancelled by the generic admin status action.

### Payment validation

With the local Laravel and Vite servers already running and MySQL migrated, run `npm run test:e2e:payments` from `frontend/`. The script uses Microsoft Edge and starts two isolated local PHP workers with synthetic test settings. The hosted page and session creation are simulated. Signed webhook requests are delivered over local HTTP to both workers, with real MySQL state and row locking. The script removes its tagged orders, payments, stock fixtures and events. Reports and screenshots are written to the ignored `cart-validation/payments-<timestamp>/` directory.

For sandbox validation with Stripe itself, configure the account, start the Stripe CLI listener forwarding to `http://127.0.0.1:8000/api/stripe/webhook`, then check the MAD total, successful and declined test cards, returning from Checkout, expiration, and a full test refund in the Dashboard. Verify signature delivery and inventory after each case. Use only Stripe's [test payment methods](https://docs.stripe.com/testing).

## Checks

Run the backend suite from `backend/`. The PHPUnit configuration uses an isolated SQLite database in memory.

```sh
php vendor/bin/phpunit
```

If PHP on Windows has the SQLite extension installed but disabled, enable it for the test command with `php -d extension=pdo_sqlite vendor/bin/phpunit`.

Run the frontend checks from `frontend/`.

```sh
npm run lint
npm run build
```

### Reproduce the cart end-to-end checks

Use a local MySQL database configured in `backend/.env`, PHP on your `PATH`, the Composer dependencies, Node.js, and an installed Microsoft Edge browser. The lockfile includes `playwright-core` as a development dependency. The runner uses the installed browser in headless mode, so a Playwright browser download is unnecessary. On a machine with Chrome instead, set `SHOPFLOW_BROWSER=chrome` before running the test command (PowerShell uses `$env:SHOPFLOW_BROWSER = 'chrome'`).

From the repository root, start Laravel in a first terminal.

```sh
cd backend
php artisan migrate
php artisan db:seed --class=AgricultureDemoSeeder
php artisan serve --host=127.0.0.1 --port=8000
```

In a second terminal, install the frontend dependencies and start Vite on the port used by the runner.

```sh
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --strictPort
```

In a third terminal, run the versioned Playwright checks.

```sh
cd frontend
npm run test:e2e
```

The script exercises the real Laravel API and MySQL. It creates two temporary clients, a category, and two products with known stock and prices. It removes those fixtures and the test accounts' tokens and cart data when the run ends, including after a test failure. The agricultural demo catalog is required for the home page and category filter checks. If repeated runs trigger the local login rate limit, wait one minute before retrying.

Each run writes 21 full-page screenshots (home, catalog, product, cart, sign-in, registration, and profile at three viewport sizes) and a JSON report under `cart-validation/<run-timestamp>/` at the repository root. Git ignores this directory, so previous runs remain available locally. The report records the scenario outcomes, HTTP responses, browser console output, and asset failures.

### Cart and stock validation results

| Check | Result |
| --- | --- |
| MySQL migrations | 14 applied locally, including cart, orders, reviews and payments |
| Laravel | 45 tests passed, 607 assertions on SQLite in memory |
| React | ESLint and Vite production build passed |
| Playwright in Microsoft Edge | 24 checks passed, including all 16 cart scenarios, the AgriNova home and catalog check, three viewport checks, browser diagnostics, and fixture cleanup |
| Other Playwright suites in Microsoft Edge and MySQL | Checkout, administration, reviews and simulated Stripe payments all passed on the audit branch, including the two-worker contention checks |
| Viewports | Desktop 1440 × 900, tablet 768 × 1024, mobile 375 × 812 |
| Network and console | Stock overflow produced the expected HTTP 422. No unexpected API or asset failures and no JavaScript exceptions |

### Checkout on MySQL and Edge

Apply migrations and keep Laravel on port 8000 and Vite on port 5173. From `backend/`, start a second Laravel process with `php artisan serve --host=127.0.0.1 --port=8001` against the same local MySQL database. From `frontend/`, run `npm run test:e2e:checkout`.

The two Laravel processes let the suite hold a test product's row lock while sending competing HTTP requests. It verifies stock contention, duplicate checkout and cancellation requests, rollback, address and order isolation, recovery after a lost checkout response, and the browser flow on desktop, tablet, and mobile. It writes 12 screenshots and a JSON report to the ignored `cart-validation/checkout-<run-timestamp>/` directory. The fixture runner removes only its temporary records. Allow the login rate-limit window to expire between the cart and checkout suites if necessary.

### Administration on MySQL and Edge

Use the same three servers as the checkout checks (Vite on 5173 and Laravel on 8000 and 8001, both attached to the same local MySQL database). From `frontend/`, run `npm run test:e2e:admin`. The runner creates a temporary administrator and client with random credentials, checks role isolation, uploads and manages a test product, fulfills and cancels test orders, and exercises an admin/client cancellation race across the two Laravel processes. It deletes only its tagged data and uploaded images. The ignored `cart-validation/admin-<timestamp>/` directory contains the report and 18 viewport screenshots. If running the browser suites sequentially, allow the login rate-limit window to expire between runs.

### Reviews on MySQL and Edge

With migrations applied and Vite plus both Laravel processes running as for the checkout checks, run `npm run test:e2e:reviews` from `frontend/`. It checks eligibility, numeric validation, concurrent submissions across both processes, moderation, changes to public statistics, the catalog filter, and customer/admin deletion. It saves nine screenshots and a JSON report under the ignored `cart-validation/reviews-<timestamp>/` directory. Only isolated test purchases, users and reviews are created and cleaned up. Allow the login rate-limit window to expire between browser suites when needed.

## Security and performance audit

The audit branch passed 45 Laravel tests (607 assertions), Pint, ESLint and the Vite production build. Composer and npm reported zero outstanding advisories after the updates. The Microsoft Edge and MySQL suites passed for the catalog, cart, checkout, administration, reviews and simulated payments.

Dashboard queries fell from 14 to 10. Initial JavaScript fell from 127.62 to 119.29 kB gzip and initial CSS from 7.20 to 5.50 kB gzip. The [audit report](docs/security-performance-audit.md) records the local benchmarks, security settings and remaining validation for external Stripe, representative load, Lighthouse and in-depth accessibility.

## Roadmap

- Production payments after sandbox acceptance.

## Third-party notices

Laravel starter code retains its MIT notice in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Dependency licenses are recorded in the package manifests and lockfiles. The storefront uses [Lucide](https://lucide.dev/) icons through its npm dependency. The AgriNova logo and generated agricultural photos are served locally from `frontend/public/`.
