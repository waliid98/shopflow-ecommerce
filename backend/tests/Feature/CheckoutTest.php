<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CheckoutTest extends TestCase
{
    use RefreshDatabase;

    public function createApplication()
    {
        $app = parent::createApplication();
        if (! $app->environment('testing')
            || $app['config']->get('database.default') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.driver') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $app['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('Checkout tests require SQLite in memory.');
        }

        return $app;
    }

    public function test_checkout_routes_require_authentication(): void
    {
        foreach ([
            ['GET', '/api/addresses'], ['POST', '/api/addresses'],
            ['PATCH', '/api/addresses/1'], ['DELETE', '/api/addresses/1'],
            ['GET', '/api/orders'], ['POST', '/api/orders'],
            ['GET', '/api/orders/1'], ['PATCH', '/api/orders/1/cancel'],
        ] as [$method, $url]) {
            $this->json($method, $url)->assertUnauthorized();
        }
    }

    public function test_address_validation_partial_updates_and_ownership(): void
    {
        $owner = User::factory()->create();
        $address = $owner->addresses()->create($this->addressFields());
        $other = User::factory()->create();
        $this->actingAs($other, 'sanctum');

        $this->getJson('/api/addresses')->assertJsonPath('data', []);
        $this->patchJson("/api/addresses/{$address->id}", ['city' => 'Agadir'])->assertNotFound();
        $this->deleteJson("/api/addresses/{$address->id}")->assertNotFound();
        $this->postJson('/api/orders', $this->checkout($address->id))->assertNotFound();
        $this->postJson('/api/addresses', ['phone' => 'invalid', 'postal_code' => '100'])
            ->assertUnprocessable()->assertJsonValidationErrors(['recipient', 'phone', 'line1', 'city', 'postal_code']);

        $id = $this->postJson('/api/addresses', $this->addressFields() + ['user_id' => $owner->id])
            ->assertCreated()->json('data.id');
        $this->patchJson("/api/addresses/{$id}", ['city' => 'Agadir'])
            ->assertOk()->assertJsonPath('data.city', 'Agadir')->assertJsonPath('data.postal_code', '01000');
        $this->getJson('/api/addresses')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $id);
        $this->deleteJson("/api/addresses/{$id}")->assertNoContent();
        $this->assertDatabaseHas('addresses', ['id' => $address->id, 'city' => 'Rabat']);
    }

    public function test_checkout_snapshots_server_values_and_replays_without_consuming_another_cart(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum');
        $address = $user->addresses()->create($this->addressFields());
        $product = $this->product();
        $this->add($product, 2);
        $payload = $this->checkout($address->id) + ['total' => '0.01', 'payment_method' => 'cash_on_delivery'];

        $order = $this->postJson('/api/orders', $payload)->assertCreated()
            ->assertJsonPath('data.subtotal', '25.50')->assertJsonPath('data.shipping_fee', '0.00')
            ->assertJsonPath('data.total', '25.50')->assertJsonPath('data.payment_method', Order::CASH_ON_DELIVERY)
            ->assertJsonPath('data.status', Order::PENDING)->assertJsonPath('data.items.0.unit_price', '12.75')
            ->assertJsonPath('data.items.0.quantity', 2)->assertJsonPath('data.delivery_address.country', 'MA')
            ->assertJsonPath('data.delivery_address.email', $user->email)->json('data');
        $this->assertMatchesRegularExpression('/^AG-[A-Z0-9]{26}$/', $order['reference']);
        $this->assertSame(1, $product->fresh()->stock);
        $this->getJson('/api/cart')->assertJsonPath('data.items', []);
        $product->update(['name' => 'Nouveau produit', 'price' => '20.00']);
        $address->update(['line1' => 'Nouvelle adresse']);
        $address->delete();
        $this->add($product, 1);

        $this->postJson('/api/orders', $payload)->assertOk()->assertJsonPath('data.id', $order['id']);
        $this->postJson('/api/orders', array_replace($payload, ['address_id' => 999]))->assertConflict();
        $this->getJson('/api/cart')->assertJsonPath('data.item_count', 1);
        $this->getJson('/api/orders/'.$order['id'])->assertOk()
            ->assertJsonPath('data.items.0.product_name', 'Produit agricole')
            ->assertJsonPath('data.items.0.unit_price', '12.75')->assertJsonPath('data.delivery_address.line1', '10 rue des Champs');
        $this->getJson('/api/orders')->assertJsonPath('data.total', 1);
        $this->assertDatabaseCount('orders', 1);
        $this->assertSame(1, $product->fresh()->stock);
    }

    public function test_checkout_rejects_empty_cart_and_revalidates_stock_and_availability(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum');
        $address = $user->addresses()->create($this->addressFields());
        $payload = $this->checkout($address->id);
        $this->postJson('/api/orders', $payload)->assertUnprocessable()->assertJsonValidationErrors('cart');
        $product = $this->product();
        $this->add($product, 2);
        $product->update(['stock' => 1]);
        $this->postJson('/api/orders', $payload)->assertUnprocessable()->assertJsonValidationErrors('cart');
        $product->update(['stock' => 3, 'is_active' => false]);
        $this->postJson('/api/orders', $payload)->assertUnprocessable()->assertJsonValidationErrors('cart');
        $this->getJson('/api/cart')->assertJsonPath('data.item_count', 2);
        $this->assertDatabaseCount('orders', 0);
        $this->assertSame(3, $product->fresh()->stock);
    }

    public function test_cancellation_is_owned_and_restores_stock_only_once(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum');
        $address = $user->addresses()->create($this->addressFields());
        $product = $this->product();
        $this->add($product, 2);
        $id = $this->postJson('/api/orders', $this->checkout($address->id))->assertCreated()->json('data.id');
        $url = "/api/orders/{$id}";
        $this->actingAs(User::factory()->create(), 'sanctum');
        $this->getJson('/api/orders')->assertJsonPath('data.total', 0);
        $this->getJson($url)->assertNotFound();
        $this->patchJson($url.'/cancel')->assertNotFound();

        $this->actingAs($user, 'sanctum');
        $order = $user->orders()->findOrFail($id);
        foreach ([Order::CONFIRMED, Order::SHIPPED, Order::DELIVERED] as $status) {
            $order->update(['status' => $status]);
            $this->patchJson($url.'/cancel')->assertConflict();
            $this->assertSame(1, $product->fresh()->stock);
        }

        $order->update(['status' => Order::PENDING]);
        $this->patchJson($url.'/cancel')->assertOk()->assertJsonPath('data.status', Order::CANCELLED);
        $this->patchJson($url.'/cancel')->assertConflict();
        $this->assertSame(3, $product->fresh()->stock);
        $this->getJson('/api/cart')->assertJsonPath('data.item_count', 0);
    }

    public function test_failure_after_a_stock_write_rolls_back_order_lines_stock_and_cart(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum');
        $address = $user->addresses()->create($this->addressFields());
        $first = $this->product();
        $second = $this->product();
        $this->add($first, 2);
        $this->add($second, 1);

        $dispatcher = Product::getEventDispatcher();
        Product::setEventDispatcher(clone $dispatcher);
        Product::updated(static function (Product $product) use ($second): void {
            if ($product->is($second)) {
                throw new \RuntimeException('Simulated failure after stock write');
            }
        });

        try {
            $this->postJson('/api/orders', $this->checkout($address->id))->assertInternalServerError();
        } finally {
            Product::setEventDispatcher($dispatcher);
        }

        $this->assertDatabaseCount('orders', 0);
        $this->assertDatabaseCount('order_items', 0);
        $this->assertSame(3, $first->fresh()->stock);
        $this->assertSame(3, $second->fresh()->stock);
        $this->getJson('/api/cart')->assertJsonPath('data.item_count', 3);
    }

    private function product(): Product
    {
        return Category::create(['name' => 'Semences', 'slug' => (string) Str::uuid()])
            ->products()->create([
                'name' => 'Produit agricole', 'slug' => (string) Str::uuid(), 'price' => '12.75', 'stock' => 3,
            ])->refresh();
    }

    private function add(Product $product, int $quantity): void
    {
        $this->postJson('/api/cart/items', ['product_id' => $product->id, 'quantity' => $quantity])->assertOk();
    }

    private function addressFields(): array
    {
        return [
            'recipient' => 'Client de test', 'phone' => '+212 612345678',
            'line1' => '10 rue des Champs', 'city' => 'Rabat', 'postal_code' => '01000',
        ];
    }

    private function checkout(int $id): array
    {
        return ['address_id' => $id, 'idempotency_key' => (string) Str::uuid()];
    }
}
