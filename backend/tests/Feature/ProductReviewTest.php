<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\Review;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProductReviewTest extends TestCase
{
    use RefreshDatabase;

    public function createApplication()
    {
        $app = parent::createApplication();
        if (! $app->environment('testing')
            || $app['config']->get('database.default') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $app['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('Review tests require SQLite in memory.');
        }

        return $app;
    }

    public function test_only_a_client_with_a_delivered_order_containing_the_product_can_review(): void
    {
        $product = $this->product();
        $other = $this->product();
        $path = $this->path($product);
        $client = User::factory()->create()->refresh();
        $this->postJson($path, $this->payload())->assertUnauthorized();
        $this->actingAs($client, 'sanctum');
        $this->postJson($path, $this->payload())->assertForbidden();

        $this->purchase($client, $other, Order::DELIVERED);
        $this->purchase($client, $product, Order::SHIPPED);
        $this->postJson($path, $this->payload())->assertForbidden();
        $this->getJson('/api/products/'.$product->id.'/review')->assertJsonPath('data.eligible', false);
        $this->purchase($client, $product, Order::DELIVERED);
        $this->getJson('/api/products/'.$product->id.'/review')->assertJsonPath('data.eligible', true);
        $this->actingAs($this->admin(), 'sanctum');
        $this->postJson($path, $this->payload())->assertForbidden();
        $this->actingAs($client, 'sanctum');
        $this->postJson($path, $this->payload() + ['status' => 'approved', 'user_id' => 999, 'product_id' => $other->id])
            ->assertCreated()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.product_id', $product->id)
            ->assertJsonPath('data.user_id', $client->id);
        $this->postJson($path, $this->payload())->assertConflict();
        $this->assertDatabaseCount('reviews', 1);
    }

    public function test_notes_and_comments_are_validated_and_ownership_is_enforced(): void
    {
        $product = $this->product();
        $client = User::factory()->create()->refresh();
        $this->purchase($client, $product, Order::DELIVERED);
        $this->actingAs($client, 'sanctum');
        $path = $this->path($product);
        foreach ([0, 6, 2.5, '5', true] as $invalid) {
            $this->postJson($path, ['rating' => $invalid, 'comment' => 'Texte'])->assertUnprocessable()->assertJsonValidationErrors('rating');
        }
        foreach ([' ', str_repeat('x', 2001)] as $invalid) {
            $this->postJson($path, ['rating' => 3, 'comment' => $invalid])->assertUnprocessable()->assertJsonValidationErrors('comment');
        }
        $id = $this->postJson($path, $this->payload())->assertCreated()->json('data.id');
        $this->patchJson('/api/reviews/'.$id, ['rating' => 7, 'comment' => 'Texte'])->assertUnprocessable();
        $this->actingAs(User::factory()->create()->refresh(), 'sanctum');
        $this->patchJson('/api/reviews/'.$id, $this->payload())->assertNotFound();
        $this->deleteJson('/api/reviews/'.$id)->assertNotFound();
        $this->getJson('/api/admin/reviews')->assertForbidden();
        $this->patchJson('/api/admin/reviews/'.$id.'/status', ['status' => 'approved', 'revision' => 1])->assertForbidden();
        $this->deleteJson('/api/admin/reviews/'.$id, ['revision' => 1])->assertForbidden();
        $this->assertDatabaseHas('reviews', ['id' => $id, 'rating' => 5, 'status' => 'pending']);
    }

    public function test_public_statistics_filters_and_versioned_moderation_follow_approved_reviews(): void
    {
        $product = $this->product();
        $first = User::factory()->create(['name' => 'Camille Test'])->refresh();
        $second = User::factory()->create()->refresh();
        $this->purchase($first, $product, Order::DELIVERED);
        $this->purchase($second, $product, Order::DELIVERED);
        $admin = $this->admin();
        $path = $this->path($product);

        $this->actingAs($first, 'sanctum');
        $a = $this->postJson($path, $this->payload())->assertCreated()->json('data');
        $this->actingAs($second, 'sanctum');
        $b = $this->postJson($path, ['rating' => 3, 'comment' => 'Deuxième commentaire.'])->assertCreated()->json('data');
        $this->getJson($path)->assertJsonPath('data.summary.average', null)->assertJsonPath('data.summary.count', 0);

        $this->actingAs($admin, 'sanctum');
        $this->getJson('/api/admin/dashboard')->assertJsonPath('data.metrics.pending_reviews', 2);
        $this->getJson('/api/admin/reviews?status=pending&rating=5&search=Camille')->assertJsonPath('data.reviews.total', 1);
        $this->moderate($a, 'approved')->assertOk();
        $this->moderate($b, 'approved')->assertOk();
        $public = $this->getJson($path.'?sort=lowest')->assertOk()
            ->assertJsonPath('data.summary.average', 4)
            ->assertJsonPath('data.summary.count', 2)
            ->assertJsonPath('data.summary.distribution.3', 1)
            ->assertJsonPath('data.summary.distribution.5', 1)
            ->assertJsonPath('data.reviews.data.0.rating', 3)
            ->assertJsonPath('data.reviews.data.1.author', 'Camille')->json('data.reviews.data.1');
        $this->assertSame(['id', 'rating', 'comment', 'author', 'verified_purchase', 'created_at'], array_keys($public));
        $this->getJson('/api/products?min_rating=4')->assertOk()
            ->assertJsonPath('data.total', 1)->assertJsonPath('data.data.0.review_count', 2);
        $this->getJson('/api/products?min_rating=5')->assertOk()->assertJsonPath('data.total', 0);

        $this->actingAs($first, 'sanctum');
        $edited = $this->patchJson('/api/reviews/'.$a['id'], ['rating' => 1, 'comment' => 'Avis révisé.'])
            ->assertOk()->assertJsonPath('data.status', 'pending')->json('data');
        $this->getJson($path)->assertJsonPath('data.summary.average', 3)->assertJsonPath('data.summary.count', 1);
        $this->actingAs($admin, 'sanctum');
        $this->moderate($a, 'approved')->assertConflict();
        $approved = $this->moderate($edited, 'approved')->assertOk()->json('data');
        $this->getJson($path)->assertJsonPath('data.summary.average', 2);
        $this->deleteJson('/api/admin/reviews/'.$a['id'], ['revision' => $approved['revision']])->assertNoContent();

        $this->actingAs($second, 'sanctum');
        $this->patchJson('/api/reviews/'.$b['id'], $this->payload())->assertOk();
        $revision = Review::findOrFail($b['id'])->revision;
        $this->actingAs($admin, 'sanctum');
        $this->moderate(['id' => $b['id'], 'revision' => $revision], 'rejected')->assertOk();
        $this->getJson($path)->assertJsonPath('data.summary.count', 0);
        $this->getJson('/api/admin/reviews')->assertJsonPath('data.statuses.rejected', 1);
        $this->actingAs($second, 'sanctum');
        $this->deleteJson('/api/reviews/'.$b['id'])->assertNoContent();
        $this->assertDatabaseCount('reviews', 0);
    }

    public function test_database_enforces_one_review_per_client_and_product(): void
    {
        $client = User::factory()->create()->refresh();
        $product = $this->product();
        $data = $this->payload() + ['product_id' => $product->id];
        $client->reviews()->create($data);
        $this->expectException(UniqueConstraintViolationException::class);
        $client->reviews()->create($data);
    }

    public function test_approved_reviews_are_paginated_and_sorted_by_rating(): void
    {
        $product = $this->product();
        for ($i = 0; $i < 7; $i++) {
            $client = User::factory()->create()->refresh();
            $review = $client->reviews()->create(['product_id' => $product->id, 'rating' => $i === 6 ? 1 : 5, 'comment' => 'Commentaire.']);
            $review->status = Review::APPROVED;
            $review->save();
        }
        $this->getJson($this->path($product).'?sort=highest')->assertOk()
            ->assertJsonPath('data.reviews.last_page', 2)->assertJsonCount(6, 'data.reviews.data');
        $this->getJson($this->path($product).'?sort=highest&page=2')->assertOk()
            ->assertJsonPath('data.reviews.data.0.rating', 1);
    }

    private function moderate(array $review, string $status)
    {
        return $this->patchJson('/api/admin/reviews/'.$review['id'].'/status', ['status' => $status, 'revision' => $review['revision']]);
    }

    private function purchase(User $user, Product $product, string $status): void
    {
        $order = $user->orders()->create([
            'reference' => 'AG-'.Str::ulid(), 'idempotency_key' => (string) Str::uuid(),
            'delivery_address' => [], 'subtotal' => '10.00', 'shipping_fee' => '0.00', 'total' => '10.00',
            'payment_method' => Order::CASH_ON_DELIVERY, 'status' => $status,
        ]);
        $order->items()->create(['product_id' => $product->id, 'product_name' => $product->name, 'unit_price' => '10.00', 'quantity' => 1, 'subtotal' => '10.00']);
    }

    private function payload(): array
    {
        return ['rating' => 5, 'comment' => 'Très bon produit.'];
    }

    private function path(Product $product): string
    {
        return '/api/products/'.$product->id.'/reviews';
    }

    private function product(): Product
    {
        return Category::create(['name' => 'Semences', 'slug' => (string) Str::uuid()])->products()->create([
            'name' => 'Semences de test', 'slug' => (string) Str::uuid(), 'price' => '10.00', 'stock' => 10,
        ])->refresh();
    }

    private function admin(): User
    {
        $user = User::factory()->create()->refresh();
        $user->forceFill(['role' => User::ROLE_ADMIN])->save();

        return $user;
    }
}
