<?php

use App\Models\Category;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Product;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

$mode = $argv[1] ?? '';
$tag = $argv[2] ?? '';
if (PHP_SAPI !== 'cli' || ! in_array($mode, ['setup', 'admin-setup', 'cleanup', 'lock', 'review-lock', 'payment-start', 'payment-lock', 'overflow', 'reset-stock'], true) || ! preg_match('/^[a-f0-9]{32}$/D', $tag)) {
    exit(1);
}

require 'vendor/autoload.php';
$app = require 'bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$driver = DB::connection()->getDriverName();
if ($driver !== 'mysql') {
    throw new RuntimeException('Cart E2E requires the local MySQL installation.');
}

$emails = ["cart-e2e-a-$tag@example.test", "cart-e2e-b-$tag@example.test"];
$slug = "cart-e2e-$tag";
$productSlugs = ["$slug-a", "$slug-b", "$slug-admin-product"];
$categorySlugs = [$slug, "$slug-admin-category", "$slug-admin-empty"];

if (in_array($mode, ['payment-start', 'payment-lock'], true)) {
    $customer = User::where('email', $emails[1])->firstOrFail();
    DB::transaction(function () use ($customer, $mode) {
        $order = $customer->orders()->where('payment_method', Order::STRIPE_CARD)
            ->latest('id')->lockForUpdate()->firstOrFail();
        $payment = $order->payment()->lockForUpdate()->firstOrFail();
        if ($mode === 'payment-lock') {
            fwrite(STDOUT, "LOCKED\n");
            fflush(STDOUT);
            fgets(STDIN);

            return;
        }
        if ($payment->status !== Payment::PENDING) {
            throw new RuntimeException('Payment fixture is not pending.');
        }
        $payment->started_at = now();
        $payment->save();

        echo json_encode([
            'id' => $order->id, 'orderReference' => $order->reference,
            'paymentReference' => $payment->reference, 'amount' => $payment->amount_minor,
        ], JSON_THROW_ON_ERROR);
    });
    exit;
}

if ($mode === 'review-lock') {
    DB::transaction(function () use ($emails) {
        User::where('email', $emails[1])->lockForUpdate()->firstOrFail();
        fwrite(STDOUT, "LOCKED\n");
        fflush(STDOUT);
        fgets(STDIN);
    });
    exit;
}

if ($mode === 'lock') {
    DB::transaction(function () use ($productSlugs) {
        Product::where('slug', $productSlugs[0])->lockForUpdate()->firstOrFail();
        fwrite(STDOUT, "LOCKED\n");
        fflush(STDOUT);
        fgets(STDIN);
    });
    exit;
}

if (in_array($mode, ['overflow', 'reset-stock'], true)) {
    $product = Product::where('slug', $productSlugs[1])->firstOrFail();
    $product->update(['stock' => $mode === 'overflow' ? 4294967295 : 4]);
    echo json_encode(['stock' => $product->stock], JSON_THROW_ON_ERROR);
    exit;
}

if ($mode === 'cleanup') {
    $images = Product::whereIn('slug', $productSlugs)->where('image', 'like', '/api/product-images/%')->pluck('image');
    $remaining = DB::transaction(function () use ($emails, $categorySlugs, $productSlugs, $tag) {
        $users = User::whereIn('email', $emails)->get();
        $userIds = $users->modelKeys();
        $orderIds = DB::table('orders')->whereIn('user_id', $userIds)->pluck('id');
        $cartIds = DB::table('carts')->whereIn('user_id', $userIds)->pluck('id');

        DB::table('payments')->whereIn('order_id', $orderIds)->delete();
        DB::table('stripe_webhook_events')->whereRaw('LEFT(id, ?) = ?', [strlen('evt_'.$tag.'_'), 'evt_'.$tag.'_'])->delete();

        foreach ($users as $user) {
            $user->tokens()->delete();
            $user->delete();
        }

        Product::whereIn('slug', $productSlugs)->delete();
        Category::whereIn('slug', $categorySlugs)->delete();

        return User::whereIn('email', $emails)->count()
            + Product::whereIn('slug', $productSlugs)->count()
            + Category::whereIn('slug', $categorySlugs)->count()
            + DB::table('personal_access_tokens')->where('tokenable_type', (new User)->getMorphClass())->whereIn('tokenable_id', $userIds)->count()
            + DB::table('reviews')->whereIn('user_id', $userIds)->count()
            + DB::table('addresses')->whereIn('user_id', $userIds)->count()
            + DB::table('orders')->whereIn('user_id', $userIds)->count()
            + DB::table('payments')->whereIn('order_id', $orderIds)->count()
            + DB::table('stripe_webhook_events')->whereRaw('LEFT(id, ?) = ?', [strlen('evt_'.$tag.'_'), 'evt_'.$tag.'_'])->count()
            + DB::table('order_items')->whereIn('order_id', $orderIds)->count()
            + DB::table('carts')->whereIn('user_id', $userIds)->count()
            + DB::table('cart_items')->whereIn('cart_id', $cartIds)->count();
    });

    foreach ($images as $image) {
        $path = 'product-images/'.basename($image);
        Storage::disk('public')->delete($path);
        $remaining += (int) Storage::disk('public')->exists($path);
    }

    echo json_encode(['remaining' => $remaining], JSON_THROW_ON_ERROR);
    exit;
}

$password = bin2hex(random_bytes(16));
$productIds = DB::transaction(function () use ($emails, $password, $slug, $productSlugs, $mode) {
    foreach ($emails as $index => $email) {
        $user = User::create(['name' => 'Client E2E', 'email' => $email, 'password' => $password]);
        if ($mode === 'admin-setup' && $index === 0) {
            $user->forceFill(['role' => User::ROLE_ADMIN])->save();
        }
    }

    $category = Category::create(['name' => 'Culture de démonstration', 'slug' => $slug]);
    $primary = $category->products()->create([
        'name' => 'Semences de laitue',
        'slug' => $productSlugs[0],
        'description' => 'Semences de laitue pour les cultures de printemps.',
        'price' => '299.00',
        'stock' => 12,
        'image' => '/agriculture/semences.webp',
    ]);
    $secondary = $category->products()->create([
        'name' => 'Arrosoir de démonstration',
        'slug' => $productSlugs[1],
        'price' => '179.00',
        'stock' => 5,
    ]);

    return [$primary->id, $secondary->id];
});

echo json_encode([
    'emails' => $emails,
    'password' => $password,
    'productIds' => $productIds,
    'driver' => $driver,
], JSON_THROW_ON_ERROR);
