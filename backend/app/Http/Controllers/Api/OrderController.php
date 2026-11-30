<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use Brick\Math\BigDecimal;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class OrderController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        return response()->json(['data' => $request->user()->orders()
            ->select(['id', 'reference', 'status', 'total', 'created_at'])
            ->latest('id')->paginate(15)]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(['data' => $request->user()->orders()->with('items')->findOrFail($id)]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'address_id' => 'required|integer:strict|min:1',
            'idempotency_key' => 'required|uuid',
        ]);

        [$order, $created] = DB::transaction(function () use ($request, $data) {
            // Cart mutations also lock this user row, before reading or writing the cart.
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $key = strtolower($data['idempotency_key']);
            $previous = $user->orders()->where('idempotency_key', $key)->first();

            if ($previous) {
                abort_if($previous->delivery_address['id'] !== $data['address_id'], 409,
                    'Cette tentative est déjà associée à une autre adresse.');

                return [$previous->load('items'), false];
            }

            $address = $user->addresses()->lockForUpdate()->findOrFail($data['address_id']);
            $cart = $user->cart()->first();
            $cartItems = $cart?->items()->orderBy('product_id')->get();

            if (! $cartItems || $cartItems->isEmpty()) {
                throw ValidationException::withMessages(['cart' => 'Votre panier est vide.']);
            }

            $lines = [];
            $products = [];
            $subtotal = BigDecimal::of('0.00');

            // Acquire the same product locks in ascending order for checkout and cancellation.
            foreach ($cartItems as $item) {
                $product = Product::query()->lockForUpdate()->find($item->product_id);
                if (! $product?->is_active || $product->stock < $item->quantity) {
                    $name = $product?->name ?? 'un produit';
                    throw ValidationException::withMessages(['cart' => "Disponibilité insuffisante pour {$name}."]);
                }

                $lineTotal = BigDecimal::of($product->price)->multipliedBy($item->quantity);
                $subtotal = $subtotal->plus($lineTotal);
                $products[$product->id] = $product;
                $lines[] = [
                    'product_id' => $product->id,
                    'product_name' => $product->name,
                    'unit_price' => $product->price,
                    'quantity' => $item->quantity,
                    'subtotal' => (string) $lineTotal,
                ];
            }

            $order = $user->orders()->create([
                'reference' => 'AG-'.Str::ulid(),
                'idempotency_key' => $key,
                'delivery_address' => $address->deliverySnapshot($user->email),
                'subtotal' => (string) $subtotal,
                'shipping_fee' => Order::SHIPPING_FEE,
                'total' => (string) $subtotal->plus(Order::SHIPPING_FEE),
                'status' => Order::PENDING,
                'payment_method' => Order::CASH_ON_DELIVERY,
            ]);
            $order->items()->createMany($lines);

            foreach ($lines as $line) {
                $products[$line['product_id']]->decrement('stock', $line['quantity']);
            }

            $cart->items()->delete();

            return [$order->load('items'), true];
        }, 3);

        return response()->json(['data' => $order], $created ? 201 : 200);
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        $order = DB::transaction(function () use ($request, $id) {
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $order = $user->orders()->lockForUpdate()->findOrFail($id);
            abort_unless($order->status === Order::PENDING, 409,
                'Seules les commandes en attente peuvent être annulées.');

            $items = $order->items()->orderBy('product_id')->get();
            foreach ($items as $item) {
                $product = Product::query()->lockForUpdate()->findOrFail($item->product_id);
                $product->increment('stock', $item->quantity);
            }

            $order->update(['status' => Order::CANCELLED]);

            return $order->setRelation('items', $items);
        }, 3);

        return response()->json(['data' => $order]);
    }
}
