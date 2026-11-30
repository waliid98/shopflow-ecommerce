<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Throwable;

class AdminProductController extends Controller
{
    public const LOW_STOCK = 5;

    private const IMAGE_URL = '/api/product-images/';

    public function image(string $file): BinaryFileResponse
    {
        $disk = Storage::disk('public');
        $path = 'product-images/'.$file;
        abort_unless($disk->exists($path), 404);

        return response()->file($disk->path($path), [
            'Cache-Control' => 'public, max-age=31536000, immutable',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => 'nullable|string|max:160',
            'category_id' => 'nullable|integer|min:1',
            'stock' => 'nullable|in:low,out,available',
        ]);
        $products = Product::query()->with('category:id,name')->whereNull('archived_at')
            ->when($filters['search'] ?? null, fn ($query, $search) => $query->where(fn ($query) => $query
                ->where('name', 'like', '%'.$search.'%')->orWhere('slug', 'like', '%'.$search.'%')))
            ->when($filters['category_id'] ?? null, fn ($query, $id) => $query->where('category_id', $id));
        match ($filters['stock'] ?? null) {
            'low' => $products->whereBetween('stock', [1, self::LOW_STOCK]),
            'out' => $products->where('stock', 0),
            'available' => $products->where('stock', '>', self::LOW_STOCK),
            default => null,
        };

        return response()->json(['data' => $products->latest('id')->paginate(15)]);
    }

    public function store(Request $request): JsonResponse
    {
        $product = $this->save($request, new Product);

        return response()->json(['data' => $product], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $product = Product::query()->whereNull('archived_at')->findOrFail($id);

        return response()->json(['data' => $this->save($request, $product)]);
    }

    public function destroy(string $id): Response
    {
        DB::transaction(function () use ($id) {
            $product = Product::query()->whereNull('archived_at')->lockForUpdate()->findOrFail($id);
            $product->is_active = false;
            $product->archived_at = now();
            $product->save();
        }, 3);

        return response()->noContent();
    }

    private function save(Request $request, Product $product): Product
    {
        $required = $product->exists ? 'sometimes|required' : 'required';
        $data = $request->validate([
            'name' => $required.'|string|max:255',
            'slug' => [...explode('|', $required), 'string', 'max:255', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', Rule::unique('products')->ignore($product)],
            'category_id' => $required.'|integer|exists:categories,id',
            'description' => 'nullable|string|max:12000',
            'price' => $required.'|numeric|decimal:0,2|min:0|max:99999999.99',
            'stock' => $required.'|integer|min:0|max:4294967295',
            'expected_stock' => ($product->exists ? 'required_with:stock|' : '').'integer|min:0|max:4294967295',
            'is_active' => 'sometimes|boolean',
            'image' => 'nullable|image|mimes:jpeg,png,webp|max:4096|dimensions:max_width=5000,max_height=5000',
            'remove_image' => 'sometimes|boolean',
        ]);
        $image = $data['image'] ?? null;
        $remove = $data['remove_image'] ?? false;
        $expected = $data['expected_stock'] ?? null;
        unset($data['image'], $data['remove_image'], $data['expected_stock']);
        $stored = null;

        if ($image) {
            $stored = $image->storeAs('product-images', Str::uuid().'.'.$image->extension(), 'public');
            abort_unless($stored, 503, 'Impossible de stocker l’image.');
            $data['image'] = self::IMAGE_URL.basename($stored);
        } elseif ($remove) {
            $data['image'] = null;
        }

        try {
            [$saved, $previousImage] = DB::transaction(function () use ($product, $data, $expected) {
                $current = $product->exists
                    ? Product::query()->whereNull('archived_at')->lockForUpdate()->findOrFail($product->id)
                    : new Product;
                if ($current->exists && array_key_exists('stock', $data)) {
                    abort_if($current->stock !== (int) $expected, 409, 'Le stock a changé. Actualisez la fiche avant de le modifier.');
                }

                $previousImage = array_key_exists('image', $data) ? $current->image : null;
                $current->fill($data)->save();

                return [$current->refresh()->load('category:id,name'), $previousImage];
            }, 3);
        } catch (Throwable $error) {
            if ($stored) {
                Storage::disk('public')->delete($stored);
            }
            throw $error;
        }

        if ($previousImage && str_starts_with($previousImage, self::IMAGE_URL)) {
            Storage::disk('public')->delete('product-images/'.basename($previousImage));
        }

        return $saved;
    }
}
