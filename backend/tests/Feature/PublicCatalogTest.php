<?php

namespace Tests\Feature;

use App\Models\Category;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PublicCatalogTest extends TestCase
{
    use RefreshDatabase;

    public function test_inactive_products_are_excluded_from_public_category_pages_and_counts(): void
    {
        $category = Category::query()->create(['name' => 'Seeds', 'slug' => 'seeds']);
        $active = $category->products()->create([
            'name' => 'Available', 'slug' => 'available', 'price' => '20.00', 'stock' => 1,
            'is_active' => true,
        ]);
        $inactive = $category->products()->create([
            'name' => 'Draft', 'slug' => 'draft', 'price' => '25.00', 'stock' => 1,
            'is_active' => false,
        ]);

        $this->getJson('/api/categories')->assertOk()->assertJsonPath('data.0.products_count', 1);
        $this->getJson('/api/categories/'.$category->id)
            ->assertOk()->assertJsonCount(1, 'data.products')->assertJsonPath('data.products.0.id', $active->id);
        $this->getJson('/api/products/'.$inactive->id)->assertNotFound();
    }

    public function test_catalog_rejects_malformed_filters(): void
    {
        $this->getJson('/api/products?search[]=seed&category_id[]=1&min_rating=6')
            ->assertUnprocessable()->assertJsonValidationErrors(['search', 'category_id', 'min_rating']);
    }
}
