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
        $minRating = $request->validate(['min_rating' => 'nullable|integer|between:1,5'])['min_rating'] ?? null;
        $products = Product::with('category')->withAvg('approvedReviews as review_average', 'rating')
            ->withCount('approvedReviews as review_count')
            ->when($minRating, fn ($query, $minimum) => $query->whereIn('products.id',
                Review::query()->approved()->select('product_id')->groupBy('product_id')->havingRaw('AVG(rating) >= ?', [(int) $minimum])))
            ->where('is_active', true)
            ->when($request->filled('search'), function ($query) use ($request) {
                $query->where('name', 'like', '%'.$request->search.'%');
            })
            ->when($request->filled('category_id'), function ($query) use ($request) {
                $query->where('category_id', $request->category_id);
            })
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
