<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdminDashboardTest extends TestCase
{
    use RefreshDatabase;

    public function createApplication()
    {
        $app = parent::createApplication();
        if (! $app->environment('testing')
            || $app['config']->get('database.default') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $app['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('Admin tests require SQLite in memory.');
        }

        return $app;
    }

    public function test_admin_routes_deny_guests_and_clients_including_unknown_records(): void
    {
        $routes = [
            ['GET', 'dashboard'], ['GET', 'user'], ['GET', 'products'], ['POST', 'products'],
            ['PATCH', 'products/1'], ['DELETE', 'products/1'], ['GET', 'categories'],
            ['POST', 'categories'], ['PATCH', 'categories/1'], ['DELETE', 'categories/1'],
            ['GET', 'orders'], ['GET', 'orders/1'], ['PATCH', 'orders/1/status'],
            ['GET', 'customers'], ['GET', 'customers/1'],
        ];
        foreach ($routes as [$method, $endpoint]) {
            $this->json($method, '/api/admin/'.$endpoint)->assertUnauthorized();
        }

        $client = User::factory()->create();
        $this->actingAs($client, 'sanctum');
        foreach ($routes as [$method, $endpoint]) {
            $this->json($method, '/api/admin/'.$endpoint, ['role' => 'admin'])->assertForbidden();
        }
        $this->assertSame(User::ROLE_CLIENT, $client->fresh()->role);
    }

    public function test_products_and_categories_manage_inventory_and_archive_history(): void
    {
        Storage::fake('public');
        $this->actingAs($this->admin(), 'sanctum');
        $category = $this->postJson('/api/admin/categories', ['name' => 'Outils', 'slug' => 'outils'])->assertCreated()->json('data.id');
        $this->patchJson("/api/admin/categories/{$category}", ['name' => 'Outillage', 'slug' => 'outils'])->assertOk();
        $empty = $this->postJson('/api/admin/categories', ['name' => 'Vide', 'slug' => 'vide'])->assertCreated()->json('data.id');
        $this->deleteJson("/api/admin/categories/{$empty}")->assertNoContent();

        $product = $this->post('/api/admin/products', [
            'name' => 'Sécateur', 'slug' => 'secateur', 'category_id' => $category, 'price' => '29.95', 'stock' => 10,
            'image' => UploadedFile::fake()->createWithContent('image.png', base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=')),
        ], ['Accept' => 'application/json'])->assertCreated()->json('data');

        $id = $product['id'];
        Storage::disk('public')->assertExists('product-images/'.basename($product['image']));
        $this->get($product['image'])->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->post("/api/admin/products/{$id}", [
            '_method' => 'PATCH',
            'image' => UploadedFile::fake()->createWithContent('image.png', '<svg xmlns="http://www.w3.org/2000/svg"/>'),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('image');
        Storage::disk('public')->assertExists('product-images/'.basename($product['image']));
        $this->patchJson("/api/admin/products/{$id}", ['stock' => 3])->assertUnprocessable();
        $this->patchJson("/api/admin/products/{$id}", ['stock' => 3, 'expected_stock' => 10])->assertOk()->assertJsonPath('data.stock', 3);
        $this->patchJson("/api/admin/products/{$id}", ['stock' => 9, 'expected_stock' => 10])->assertConflict();
        $this->patchJson("/api/admin/products/{$id}", ['price' => '34.00', 'slug' => 'secateur'])->assertOk()->assertJsonPath('data.stock', 3);
        $this->getJson('/api/admin/products?stock=low&search=secateur&category_id='.$category)
            ->assertOk()->assertJsonPath('data.total', 1);
        $this->deleteJson("/api/admin/categories/{$category}")->assertConflict();

        $customer = User::factory()->create();
        $order = $this->order($customer, Product::findOrFail($id), quantity: 2);
        $this->actingAs($this->admin(), 'sanctum');
        $this->deleteJson("/api/admin/products/{$id}")->assertNoContent();
        $this->getJson("/api/products/{$id}")->assertNotFound();
        $this->getJson("/api/categories/{$category}")->assertJsonPath('data.products', []);
        $this->getJson('/api/admin/products')->assertJsonPath('data.total', 0);
        $this->getJson('/api/admin/categories')->assertJsonPath('data.data.0.products_count', 1);
        $this->getJson('/api/admin/orders/'.$order['id'])->assertJsonPath('data.items.0.product_name', 'Sécateur');
        $this->patchJson('/api/admin/orders/'.$order['id'].'/status', ['status' => Order::CANCELLED])->assertOk();
        $this->assertSame(3, Product::findOrFail($id)->stock);
        $this->deleteJson("/api/admin/categories/{$category}")->assertConflict();
    }

    public function test_admin_transitions_reject_skips_and_cancel_once_without_deducting_again(): void
    {
        $customer = User::factory()->create();
        $product = $this->product();
        $first = $this->order($customer, $product);
        $second = $this->order($customer, $product);
        $admin = $this->admin();
        $this->actingAs($admin, 'sanctum');
        $firstUrl = '/api/admin/orders/'.$first['id'].'/status';
        $secondUrl = '/api/admin/orders/'.$second['id'].'/status';

        $this->patchJson($firstUrl, ['status' => Order::SHIPPED])->assertConflict();
        $this->patchJson($firstUrl, ['status' => Order::CONFIRMED])->assertOk()->assertJsonPath('data.status', Order::CONFIRMED);
        $this->assertSame(8, $product->fresh()->stock);
        $this->actingAs($customer, 'sanctum');
        $this->patchJson('/api/orders/'.$first['id'].'/cancel')->assertConflict();
        $this->actingAs($admin, 'sanctum');
        $this->patchJson($firstUrl, ['status' => Order::CANCELLED])->assertOk()->assertJsonPath('data.status', Order::CANCELLED);
        $this->patchJson($firstUrl, ['status' => Order::CANCELLED])->assertConflict();
        $this->assertSame(9, $product->fresh()->stock);

        $this->patchJson($secondUrl, ['status' => Order::CONFIRMED])->assertOk();
        $this->patchJson($secondUrl, ['status' => Order::SHIPPED])->assertOk();
        $this->patchJson($secondUrl, ['status' => Order::CANCELLED])->assertConflict();
        $this->patchJson($secondUrl, ['status' => Order::DELIVERED])->assertOk()->assertJsonPath('data.status', Order::DELIVERED);
        $this->assertNotNull(Order::findOrFail($second['id'])->delivered_at);
        $this->assertSame(9, $product->fresh()->stock);
    }

    public function test_dashboard_and_customer_statistics_use_delivered_orders_and_safe_fields(): void
    {
        $admin = $this->admin();
        $customer = User::factory()->create(['name' => 'Client AgriNova']);
        $product = $this->product();
        $pending = $this->order($customer, $product);
        $delivered = $this->order($customer, $product, quantity: 2);
        Order::findOrFail($delivered['id'])->forceFill(['status' => Order::DELIVERED, 'delivered_at' => now()])->save();
        $product->update(['stock' => 1]);

        $this->actingAs($admin, 'sanctum');
        $this->getJson('/api/admin/dashboard')->assertOk()
            ->assertJsonPath('data.metrics.revenue', '25.50')
            ->assertJsonPath('data.metrics.orders', 2)
            ->assertJsonPath('data.metrics.customers', 1)
            ->assertJsonPath('data.metrics.products', 1)
            ->assertJsonPath('data.metrics.pending', 1)
            ->assertJsonPath('data.metrics.low_stock', 1)
            ->assertJsonPath('data.metrics.out_of_stock', 0)
            ->assertJsonCount(14, 'data.sales')
            ->assertJsonPath('data.sales.13.total', '25.50')
            ->assertJsonPath('data.top_products.0.quantity', 2);
        $this->getJson('/api/admin/orders?status=pending&search='.$pending['reference'])
            ->assertOk()->assertJsonPath('data.data.0.id', $pending['id']);
        $this->getJson('/api/admin/customers?search=AgriNova')->assertJsonPath('data.total', 1);
        $profile = $this->getJson('/api/admin/customers/'.$customer->id)->assertOk()
            ->assertJsonPath('data.revenue', '25.50')
            ->assertJsonPath('data.customer.orders_count', 2)
            ->assertJsonPath('data.customer.delivered_count', 1)
            ->assertJsonPath('data.orders.total', 2)->json('data.customer');
        $this->assertSame(['id', 'name', 'email', 'created_at', 'orders_count', 'delivered_count'], array_keys($profile));
        $this->getJson('/api/admin/customers/'.$admin->id)->assertNotFound();
    }

    private function admin(): User
    {
        $user = User::factory()->create();
        $user->forceFill(['role' => User::ROLE_ADMIN])->save();

        return $user;
    }

    private function product(): Product
    {
        return Category::create(['name' => 'Semences', 'slug' => (string) Str::uuid()])
            ->products()->create([
                'name' => 'Produit agricole', 'slug' => (string) Str::uuid(), 'price' => '12.75', 'stock' => 10,
            ])->refresh();
    }

    private function order(User $customer, Product $product, int $quantity = 1): array
    {
        $this->actingAs($customer, 'sanctum');
        $address = $customer->addresses()->create([
            'recipient' => $customer->name, 'phone' => '+212612345678',
            'line1' => '10 rue des Champs', 'city' => 'Rabat', 'postal_code' => '01000',
        ]);
        $this->postJson('/api/cart/items', ['product_id' => $product->id, 'quantity' => $quantity])->assertOk();

        return $this->postJson('/api/orders', ['address_id' => $address->id, 'idempotency_key' => (string) Str::uuid()])
            ->assertCreated()->json('data');
    }
}
