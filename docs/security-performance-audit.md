# Security and performance audit — 2026-12-03

The API review covered route middleware, client and administrator access, ownership checks, request validation, model assignment, SQL bindings, uploads, and payment state transitions. Cart, address, order, review and payment access use the signed-in user's records. Admin routes use the server-side role gate. Customer text is rendered as React text. Product uploads require validated JPEG, PNG or WebP content and dimensions, use generated filenames, and are served with `nosniff`.

Sanctum now accepts bearer tokens for the API and applies an eight-hour default lifetime, including tokens issued before this change. Set `SANCTUM_EXPIRATION` in minutes to adjust the lifetime. The scheduler prunes expired tokens after a 24-hour grace period. Registration and login share a five-per-minute IP limit. Opening or cancelling a payment session has a separate per-user limit of ten per minute. The Stripe callback authenticates the signed raw body and deduplicates events in the same transaction as the payment update. Card payments remain in test mode and cash on delivery remains available.

For a hosted environment, configure `APP_ENV=production`, `APP_DEBUG=false`, HTTPS, `SESSION_SECURE_COOKIE=true` and a unique application key. Serve Laravel from `backend/public` and keep configuration and storage outside the web root. Use the same-origin API proxy where possible. For a separately hosted frontend, set `CORS_ALLOWED_ORIGINS` to the exact comma-separated frontend origins and configure `VITE_API_URL`. Cross-origin cookie credentials are disabled. Keep Stripe test secrets outside the repository and run the Laravel scheduler.

The Composer audit initially raised five advisories across Symfony HTTP Kernel, Mailer and Routing. The npm audit raised one critical advisory for `cross-spawn`. Targeted lockfile updates cleared both audits. A pattern scan of the tracked Git history found no matches for common Stripe, GitHub and AWS key formats, Laravel application keys or private key headers.

## Backend measurements

The category endpoint now excludes inactive products from results and category counts. The public catalog validates search and category filters before querying. Catalog, review, order and admin list code uses eager loading or SQL aggregates for related records. Dashboard metrics for orders and products now use two aggregate queries in place of six. Public text search still uses a substring match and can become expensive on a much larger catalog.

In a direct comparison of the two dashboard controllers on the same local MySQL data, 15 measured calls per version returned identical response data. SQL queries per call fell from 14 to 10, p50 from 7.3 to 6.0 ms, and p95 from 8.0 to 6.3 ms. This measurement excludes HTTP and authentication overhead. Checkout and cancellation still acquire inventory row locks one product at a time in ascending ID order.

MySQL `SHOW INDEX` and representative `EXPLAIN` queries confirmed indexed lookups for product categories, review status by product, order ownership/idempotency and payment expiry. MySQL used a backwards primary-key scan for the unfiltered catalog and a filesort for the sampled order history query despite the existing `(user_id, id)` index. Keep the existing indexes until representative data shows where a new index is needed.

Local HTTP timings in milliseconds, measured against MySQL with Laravel's Windows development server. Each endpoint had one warm-up batch and five measured batches at each concurrency level. The table shows the observed p95 before and after. These small samples include request queuing and do not establish production latency or throughput.

| Endpoint | 1 concurrent | 2 concurrent | 4 concurrent |
| --- | ---: | ---: | ---: |
| `/api/health` | 34 → 18 | 74 → 36 | 74 → 74 |
| `/api/categories` | 63 → 40 | 111 → 90 | 181 → 138 |
| `/api/products` | 40 → 40 | 118 → 84 | 174 → 150 |
| `/api/products?search=irrigation` | 35 → 35 | 62 → 69 | 129 → 117 |
| `/api/products?min_rating=4` | 44 → 58 | 86 → 62 | 144 → 103 |

## Frontend measurements

Checkout, payment feedback and admin views load on demand. Vite's initial JavaScript fell from 409.40 kB to 370.47 kB (127.62 to 119.29 kB gzip). Initial CSS fell from 31.24 to 22.25 kB (7.20 to 5.50 kB gzip), with the admin CSS deferred. The site retains the same styles and image assets. The home and catalog views request categories and products separately, with no repeated requests within the sampled page loads. Images already use lazy loading below the fold and the home hero has high fetch priority.

Edge checks of the public pages covered keyboard access to the skip link, page language, main landmarks, image alt attributes and horizontal overflow at mobile and desktop sizes. The Playwright suites also cover tablet layouts. ESLint and the Vite production build passed. Lighthouse was unavailable locally. A fuller accessibility audit and a load test with representative data and production-like workers remain open. Stripe's hosted test checkout still needs external validation.

The health endpoint and newly issued token labels use AgriNova. The repository and local database names retain their existing identifiers. The existing session storage key remains compatible with browsers already signed in. The unused legacy hero image is outside the build.

## Verification

- PHP 8.5.11 with SQLite in memory. All 41 existing Laravel tests passed on the baseline (584 assertions). The final suite passed all 45 tests (607 assertions).
- Pint, ESLint and the Vite production build passed. Composer and npm reported zero outstanding advisories after the targeted updates.
- Microsoft Edge and local MySQL validated the catalog and cart (24 checks), checkout, administration, reviews and simulated Stripe payments. The transaction suites included contention across two Laravel workers. Stripe session creation and hosted Checkout were simulated.
- The 14 MySQL migrations were already applied. No new migration was required.

## Remaining validation

- Stripe external validation with a real Stripe test account, hosted Checkout and Stripe-delivered webhooks. That validation must cover successful and declined card payments, session expiry, refunds and stock reconciliation.
- Representative load tests with realistic catalog and order volumes, production-like workers and sustained concurrency.
- Lighthouse. It was unavailable in the local environment.
- In-depth accessibility audit, including complete keyboard flows and assistive technology. The local Edge checks covered selected landmarks, skip links, image alt attributes and layout overflow.
