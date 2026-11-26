# ShopFlow E-commerce

ShopFlow is a full-stack storefront built with Laravel and React. It includes a responsive product catalog backed by MySQL and an account area secured with Laravel Sanctum.

## Features

- Storefront with category browsing, featured catalog items, and product detail pages.
- Public catalog with search, category filters, and server-side pagination.
- Registration, login, profile access, and logout with Sanctum bearer tokens. Logout revokes the token used for the request.
- Client and Admin roles. Public registration creates a Client account, and the Admin API route enforces a server-side authorization check.
- Request validation, authentication rate limiting, and loading, error, and empty states in the storefront.

## Tech stack

| Layer | Tools |
| --- | --- |
| Backend | Laravel 13, PHP, Laravel Sanctum |
| Frontend | React 19, React Router, Vite, Axios, Lucide |
| Persistence | MySQL for local application data, SQLite in memory for Laravel tests |
| Verification | PHPUnit, ESLint, Vite production build |

`backend/` contains the Laravel API, migrations, seeders, and tests. `frontend/` contains the React storefront.

## Local setup

Install PHP 8.3 or later with the project extensions, including `pdo_mysql` for the application and `pdo_sqlite` for tests. Use Composer 2, MySQL, and Node.js 24 LTS with npm.

```sh
git clone https://github.com/waliid98/shopflow-ecommerce.git
cd shopflow-ecommerce/backend
composer install
cp .env.example .env
php artisan key:generate
```

On PowerShell, use `Copy-Item .env.example .env` for the copy step. Create a local MySQL database named `shopflow_db` and set these values in `backend/.env` using your own database credentials.

```dotenv
APP_NAME=ShopFlow
APP_URL=http://127.0.0.1:8000
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=shopflow_db
DB_USERNAME=your_mysql_user
DB_PASSWORD=your_mysql_password
```

Run the migrations and optionally populate a fresh local database with the demo catalog.

```sh
php artisan migrate
php artisan db:seed --class=CategorySeeder
php artisan db:seed --class=ProductSeeder
php artisan serve --host=127.0.0.1 --port=8000
```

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
| `GET /api/admin/user` | Admin | Read the current Admin profile |

Registration returns `201`, and login returns `200`. Both responses include `data.user`, `data.token`, and `data.token_type`. Common error responses include `401` for invalid credentials or missing authentication, `403` for insufficient permissions, `422` for validation failures, and `429` when the authentication rate limit is reached.

## Checks

Run the backend suite from `backend/`. The PHPUnit configuration uses an isolated SQLite database in memory.

```sh
php vendor/bin/phpunit
```

Run the frontend checks from `frontend/`.

```sh
npm run lint
npm run build
```

## Roadmap

- Shopping cart and stock checks.
- Checkout and payment integration.
- Order history for customers and order management for administrators.
- Admin catalog management and product image uploads.

## Third-party notices

Laravel starter code retains its MIT notice in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Dependency licenses are recorded in the package manifests and lockfiles. The storefront uses [Lucide](https://lucide.dev/) icons through its npm dependency.
