<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\Review;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProductController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => 'nullable|string|max:255',
            'category_id' => 'nullable|integer|min:1',
            'min_rating' => 'nullable|integer|between:1,5',
        ]);
        $products = Product::with('category')->withAvg('approvedReviews as review_average', 'rating')
            ->withCount('approvedReviews as review_count')
            ->when($filters['min_rating'] ?? null, fn ($query, $minimum) => $query->whereIn('products.id',
                Review::query()->approved()->select('product_id')->groupBy('product_id')->havingRaw('AVG(rating) >= ?', [(int) $minimum])))
            ->where('is_active', true)
            ->when($request->filled('search'), fn ($query) => $query->where('name', 'like', '%'.$filters['search'].'%'))
            ->when($filters['category_id'] ?? null, fn ($query, $id) => $query->where('category_id', $id))
            ->orderByDesc('id')
            ->paginate(12);

        return response()->json([
            'success' => true,
            'data' => $products,
        ]);
    }

    public function show(Product $product): JsonResponse
    {
        abort_unless($product->is_active, 404);

        return response()->json([
            'success' => true,
            'data' => $product->load('category'),
        ]);
    }
}
