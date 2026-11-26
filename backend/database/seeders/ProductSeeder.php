<?php

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Database\Seeder;

class ProductSeeder extends Seeder
{
    public function run(): void
    {
        $products = [
            ['category' => 'electronics', 'name' => 'Wireless Headphones', 'slug' => 'wireless-headphones', 'price' => 399.00, 'stock' => 25],
            ['category' => 'electronics', 'name' => 'Smart Watch', 'slug' => 'smart-watch', 'price' => 699.00, 'stock' => 15],
            ['category' => 'electronics', 'name' => 'Bluetooth Speaker', 'slug' => 'bluetooth-speaker', 'price' => 249.00, 'stock' => 30],
            ['category' => 'fashion', 'name' => 'Classic T-Shirt', 'slug' => 'classic-tshirt', 'price' => 149.00, 'stock' => 50],
            ['category' => 'fashion', 'name' => 'Casual Sneakers', 'slug' => 'casual-sneakers', 'price' => 449.00, 'stock' => 20],
            ['category' => 'home-living', 'name' => 'Desk Lamp', 'slug' => 'desk-lamp', 'price' => 199.00, 'stock' => 18],
            ['category' => 'sports', 'name' => 'Yoga Mat', 'slug' => 'yoga-mat', 'price' => 179.00, 'stock' => 35],
            ['category' => 'books', 'name' => 'Clean Code Book', 'slug' => 'clean-code-book', 'price' => 299.00, 'stock' => 12],
        ];

        foreach ($products as $item) {
            $category = Category::where('slug', $item['category'])->firstOrFail();

            Product::updateOrCreate(
                ['slug' => $item['slug']],
                [
                    'category_id' => $category->id,
                    'name' => $item['name'],
                    'slug' => $item['slug'],
                    'description' => 'High-quality ' . $item['name'],
                    'price' => $item['price'],
                    'stock' => $item['stock'],
                    'image' => null,
                    'is_active' => true,
                ]
            );
        }
    }
}
