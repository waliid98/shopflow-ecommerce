<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\Product;
use App\Models\User;
use Brick\Math\BigDecimal;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CartController extends Controller
{
    private const QUANTITY_RULE = 'required|integer:strict|min:1|max:4294967295';

    public function show(Request $request): JsonResponse
    {
        return $this->snapshot($request->user()->cart()->first());
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'product_id' => 'required|integer:strict|min:1',
            'quantity' => self::QUANTITY_RULE,
        ]);

        return $this->mutate($request, function (User $user) use ($data) {
            $product = Product::query()->lockForUpdate()->find($data['product_id']);
            $cart = $user->cart()->firstOrCreate();
            $item = $cart->items()->firstOrNew(['product_id' => $data['product_id']]);
            $quantity = $item->quantity + (int) $data['quantity'];

            $this->checkStock($product, $quantity);
            $item->quantity = $quantity;
            $cart->items()->save($item);

            return $cart;
        });
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return $this->mutate($request, function (User $user) use ($request, $id) {
            $item = $this->findItem($user, $id);
            $data = $request->validate(['quantity' => self::QUANTITY_RULE]);
            $quantity = (int) $data['quantity'];

            $this->checkStock($item->product()->lockForUpdate()->first(), $quantity);
            $item->update(['quantity' => $quantity]);

            return $item->cart;
        });
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        return $this->mutate($request, function (User $user) use ($id) {
            $item = $this->findItem($user, $id);
            $cart = $item->cart;
            $item->delete();

            return $cart;
        });
    }

    public function clear(Request $request): JsonResponse
    {
        return $this->mutate($request, function (User $user) {
            $cart = $user->cart()->first();
            $cart?->items()->delete();

            return $cart;
        });
    }

    private function findItem(User $user, string $id): CartItem
    {
        $cart = $user->cart()->first();
        abort_if($cart === null, 404);

        return $cart->items()->findOrFail($id);
    }

    private function checkStock(?Product $product, int $quantity): void
    {
        if (! $product?->is_active) {
            throw ValidationException::withMessages(['product_id' => 'Ce produit est indisponible.']);
        }

        if ($quantity > $product->stock) {
            throw ValidationException::withMessages([
                'quantity' => "Stock insuffisant. Quantité disponible : {$product->stock}.",
            ]);
        }
    }

    private function mutate(Request $request, Closure $change): JsonResponse
    {
        return DB::transaction(function () use ($request, $change) {
            // Lock an existing row even before the user's first cart is created.
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);

            return $this->snapshot($change($user));
        }, 3);
    }

    private function snapshot(?Cart $cart): JsonResponse
    {
        $items = $cart?->items()->join('products', 'products.id', '=', 'cart_items.product_id')
            ->orderBy('cart_items.id')->get([
                'cart_items.*', 'products.name', 'products.image', 'products.price',
                'products.stock', 'products.is_active',
            ]) ?? collect();

        $total = BigDecimal::of('0.00');
        $lines = $items->map(function (CartItem $item) use (&$total) {
            $product = new Product($item->only(['name', 'image', 'price', 'stock', 'is_active']));
            $item->setRelation('product', $product);
            $subtotal = $item->subtotal();
            $total = $total->plus($subtotal);

            return [
                'id' => $item->id,
                'quantity' => $item->quantity,
                'product' => ['id' => $item->product_id, ...$product->toArray()],
                'subtotal' => (string) $subtotal,
            ];
        });

        return response()->json(['data' => [
            'items' => $lines,
            'item_count' => $items->sum('quantity'),
            'total' => (string) $total,
        ]]);
    }
}
