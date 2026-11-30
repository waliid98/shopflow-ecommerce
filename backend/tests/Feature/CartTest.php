<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CartTest extends TestCase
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
            throw new \RuntimeException('Cart tests require SQLite in memory.');
        }

        return $app;
    }

    public function test_every_cart_route_requires_authentication(): void
    {
        $this->getJson('/api/cart')->assertUnauthorized();
        $this->postJson('/api/cart/items')->assertUnauthorized();
        $this->patchJson('/api/cart/items/1')->assertUnauthorized();
        $this->deleteJson('/api/cart/items/1')->assertUnauthorized();
        $this->deleteJson('/api/cart')->assertUnauthorized();
    }

    public function test_cart_merges_items_and_recalculates_totals_without_reserving_stock(): void
    {
        $product = $this->product();
        $other = $this->product(['price' => '7.99']);
        $user = $this->signIn();

        $this->getJson('/api/cart')->assertOk()->assertExactJson($this->emptyCart());
        $this->assertDatabaseCount('carts', 0);
        $item = $this->add($product, 1)->assertOk()->json('data.items.0.id');

        $this->add($product, 2)->assertOk()
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.id', $item)
            ->assertJsonPath('data.items.0.product.id', $product->id)
            ->assertJsonPath('data.items.0.product.image', $product->image)
            ->assertJsonPath('data.items.0.subtotal', '30.15')
            ->assertJsonPath('data.item_count', 3)
            ->assertJsonPath('data.total', '30.15');

        $this->add($other, 1)->assertOk()->assertJsonPath('data.total', '38.14');
        $this->patchJson("/api/cart/items/{$item}", ['quantity' => 2])
            ->assertOk()->assertJsonPath('data.total', '28.09');
        $product->update(['price' => '12.00']);
        $this->getJson('/api/cart')->assertOk()->assertJsonPath('data.total', '31.99');
        $this->deleteJson("/api/cart/items/{$item}")
            ->assertOk()->assertJsonPath('data.total', '7.99');
        $this->deleteJson('/api/cart')->assertOk()->assertExactJson($this->emptyCart());
        $this->deleteJson('/api/cart')->assertOk()->assertExactJson($this->emptyCart());
        $this->assertDatabaseHas('carts', ['user_id' => $user->id]);
        $this->assertDatabaseCount('cart_items', 0);
        $this->assertSame(3, $product->fresh()->stock);
    }

    public function test_invalid_quantities_are_rejected_on_add_and_update(): void
    {
        $product = $this->product();
        $this->signIn();
        $item = $this->add($product, 1)->assertOk()->json('data.items.0.id');

        foreach ([null, true, 0, -1, 1.5, '2', 'abc', 4294967296] as $quantity) {
            $this->add($product, $quantity)->assertUnprocessable()->assertJsonValidationErrors('quantity');
            $this->patchJson("/api/cart/items/{$item}", ['quantity' => $quantity])
                ->assertUnprocessable()->assertJsonValidationErrors('quantity');
        }

        $this->getJson('/api/cart')->assertOk()->assertJsonPath('data.item_count', 1);
    }

    public function test_unavailable_products_and_insufficient_stock_are_rejected(): void
    {
        $product = $this->product();
        $inactive = $this->product(['is_active' => false]);
        $soldOut = $this->product(['stock' => 0]);
        $this->signIn();

        $this->add($inactive, 1)->assertUnprocessable()->assertJsonValidationErrors('product_id');
        $this->postJson('/api/cart/items', ['product_id' => 999, 'quantity' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('product_id');
        $this->add($soldOut, 1)->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->add($product, 4)->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->assertDatabaseCount('carts', 0);

        $item = $this->add($product, 2)->assertOk()->json('data.items.0.id');
        $this->add($product, 2)->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $product->update(['stock' => 1]);
        $this->patchJson("/api/cart/items/{$item}", ['quantity' => 2])
            ->assertUnprocessable()->assertJsonValidationErrors('quantity');
        $this->patchJson("/api/cart/items/{$item}", ['quantity' => 1])
            ->assertOk()->assertJsonPath('data.item_count', 1);
        $product->update(['is_active' => false]);
        $this->patchJson("/api/cart/items/{$item}", ['quantity' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('product_id');
        $this->getJson('/api/cart')->assertOk()->assertJsonPath('data.items.0.product.is_active', false);
        $this->deleteJson("/api/cart/items/{$item}")->assertOk()->assertExactJson($this->emptyCart());
    }

    public function test_users_can_only_access_their_own_cart_items(): void
    {
        $product = $this->product();
        $owner = $this->signIn();
        $item = $this->add($product, 3)->assertOk()->json('data.items.0.id');

        $this->signIn();
        $this->getJson('/api/cart')->assertOk()->assertExactJson($this->emptyCart());
        $this->add($product, 3)->assertOk()->assertJsonPath('data.item_count', 3);
        $this->patchJson("/api/cart/items/{$item}", ['quantity' => 1])->assertNotFound();
        $this->deleteJson("/api/cart/items/{$item}")->assertNotFound();
        $this->deleteJson('/api/cart')->assertOk()->assertExactJson($this->emptyCart());

        $this->signIn($owner);
        $this->getJson('/api/cart')->assertOk()
            ->assertJsonPath('data.items.0.id', $item)
            ->assertJsonPath('data.item_count', 3);
    }

    private function signIn(?User $user = null): User
    {
        $user ??= User::factory()->create();
        $this->app['auth']->forgetGuards();
        $this->withToken($user->createToken('cart-test')->plainTextToken);

        return $user;
    }

    private function product(array $attributes = []): Product
    {
        $slug = fake()->unique()->slug();
        $category = Category::create(['name' => $slug, 'slug' => $slug]);

        return $category->products()->create([
            'name' => $slug,
            'slug' => $slug,
            'image' => 'https://example.test/product.png',
            'price' => '10.05',
            'stock' => 3,
            ...$attributes,
        ]);
    }

    private function add(Product $product, mixed $quantity)
    {
        return $this->postJson('/api/cart/items', ['product_id' => $product->id, 'quantity' => $quantity]);
    }

    private function emptyCart(): array
    {
        return ['data' => ['items' => [], 'item_count' => 0, 'total' => '0.00']];
    }
}
