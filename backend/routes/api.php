<?php

use App\Http\Controllers\Api\AddressController;
use App\Http\Controllers\Api\AdminCategoryController;
use App\Http\Controllers\Api\AdminCustomerController;
use App\Http\Controllers\Api\AdminDashboardController;
use App\Http\Controllers\Api\AdminOrderController;
use App\Http\Controllers\Api\AdminProductController;
use App\Http\Controllers\Api\AdminReviewController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CartController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\ProductController;
use App\Http\Controllers\Api\ReviewController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

// API Health Check
Route::get('/health', function () {
    return response()->json([
        'status' => 'success',
        'message' => 'ShopFlow API is running',
    ]);
});

Route::get('/product-images/{file}', [AdminProductController::class, 'image'])
    ->where('file', '[0-9a-f-]{36}\.(?:jpeg|jpg|png|webp)');

// Public Categories
Route::get('/categories', [CategoryController::class, 'index']);
Route::get('/categories/{category}', [CategoryController::class, 'show']);

// Public Products
Route::get('/products', [ProductController::class, 'index']);
Route::get('/products/{product}', [ProductController::class, 'show']);
Route::get('/products/{product}/reviews', [ReviewController::class, 'index'])->whereNumber('product');

Route::get('/payment-options', [PaymentController::class, 'options']);
Route::post('/stripe/webhook', [PaymentController::class, 'webhook'])->name('stripe.webhook');

Route::middleware('throttle:5,1')->group(function () {
    Route::post('/register', [AuthController::class, 'register']);
    Route::post('/login', [AuthController::class, 'login']);
});

Route::middleware('auth:sanctum')->group(function () {
    Route::prefix('cart')->controller(CartController::class)->group(function () {
        Route::get('/', 'show');
        Route::post('/items', 'store');
        Route::patch('/items/{id}', 'update')->whereNumber('id');
        Route::delete('/items/{id}', 'destroy')->whereNumber('id');
        Route::delete('/', 'clear');
    });

    Route::prefix('addresses')->controller(AddressController::class)->group(function () {
        Route::get('/', 'index');
        Route::post('/', 'store');
        Route::patch('/{id}', 'update')->whereNumber('id');
        Route::delete('/{id}', 'destroy')->whereNumber('id');
    });

    Route::prefix('orders')->controller(OrderController::class)->group(function () {
        Route::post('/', 'store');
        Route::get('/', 'index');
        Route::get('/{id}', 'show')->whereNumber('id');
        Route::patch('/{id}/cancel', 'cancel')->whereNumber('id');
    });

    Route::get('/orders/{id}/payment', [PaymentController::class, 'show'])->whereNumber('id');
    Route::post('/orders/{id}/payment/session', [PaymentController::class, 'start'])->whereNumber('id')->middleware('throttle:10,1');
    Route::post('/orders/{id}/payment/cancel', [PaymentController::class, 'cancel'])->whereNumber('id')->middleware('throttle:10,1');

    Route::get('/products/{product}/review', [ReviewController::class, 'own'])->whereNumber('product');
    Route::post('/products/{product}/reviews', [ReviewController::class, 'store'])->whereNumber('product');
    Route::patch('/reviews/{id}', [ReviewController::class, 'update'])->whereNumber('id');
    Route::delete('/reviews/{id}', [ReviewController::class, 'destroy'])->whereNumber('id');

    Route::get('/user', fn (Request $request) => $request->user());
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::prefix('admin')->middleware('can:access-admin')->group(function () {
        Route::get('/user', fn (Request $request) => $request->user());
        Route::get('/dashboard', AdminDashboardController::class);

        Route::prefix('products')->controller(AdminProductController::class)->group(function () {
            Route::get('/', 'index');
            Route::post('/', 'store');
            Route::patch('/{id}', 'update')->whereNumber('id');
            Route::delete('/{id}', 'destroy')->whereNumber('id');
        });

        Route::prefix('categories')->controller(AdminCategoryController::class)->group(function () {
            Route::get('/', 'index');
            Route::post('/', 'store');
            Route::patch('/{id}', 'update')->whereNumber('id');
            Route::delete('/{id}', 'destroy')->whereNumber('id');
        });

        Route::prefix('orders')->controller(AdminOrderController::class)->group(function () {
            Route::get('/', 'index');
            Route::get('/{id}', 'show')->whereNumber('id');
            Route::patch('/{id}/status', 'status')->whereNumber('id');
        });

        Route::get('/reviews', [AdminReviewController::class, 'index']);
        Route::patch('/reviews/{id}/status', [AdminReviewController::class, 'status'])->whereNumber('id');
        Route::delete('/reviews/{id}', [AdminReviewController::class, 'destroy'])->whereNumber('id');

        Route::get('/customers', [AdminCustomerController::class, 'index']);
        Route::get('/customers/{id}', [AdminCustomerController::class, 'show'])->whereNumber('id');
    });
});
