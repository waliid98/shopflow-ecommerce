<?php

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

$mode = $argv[1] ?? '';
$tag = $argv[2] ?? '';
if (PHP_SAPI !== 'cli' || ! in_array($mode, ['setup', 'cleanup'], true) || ! preg_match('/^[a-f0-9]{32}$/D', $tag)) {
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
$productSlugs = ["$slug-a", "$slug-b"];

if ($mode === 'cleanup') {
    DB::transaction(function () use ($emails, $slug, $productSlugs) {
        foreach (User::whereIn('email', $emails)->get() as $user) {
            $user->tokens()->delete();
            $user->delete();
        }

        Product::whereIn('slug', $productSlugs)->delete();
        Category::where('slug', $slug)->delete();
    });

    echo json_encode([
        'remaining' => User::whereIn('email', $emails)->count()
            + Product::whereIn('slug', $productSlugs)->count()
            + Category::where('slug', $slug)->count(),
    ], JSON_THROW_ON_ERROR);
    exit;
}

$password = bin2hex(random_bytes(16));
$productIds = DB::transaction(function () use ($emails, $password, $slug, $productSlugs) {
    foreach ($emails as $email) {
        User::create(['name' => 'Client E2E', 'email' => $email, 'password' => $password]);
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
