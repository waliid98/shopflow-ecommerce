<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Services\OrderTransitions;
use App\Services\StripeCheckout;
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
            ->select(['id', 'reference', 'status', 'total', 'payment_method', 'created_at'])->with('payment')
            ->latest('id')->paginate(15)]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(['data' => $request->user()->orders()->with(['items', 'payment'])->findOrFail($id)]);
    }

    public function store(Request $request, StripeCheckout $stripe): JsonResponse
    {
        $data = $request->validate([
            'address_id' => 'required|integer:strict|min:1',
            'idempotency_key' => 'required|uuid',
            'payment_method' => 'sometimes|required|in:cash_on_delivery,stripe_card',
        ]);

        [$order, $created] = DB::transaction(function () use ($request, $data, $stripe) {
            // Cart mutations also lock this user row, before reading or writing the cart.
            $user = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $key = strtolower($data['idempotency_key']);
            $method = $data['payment_method'] ?? Order::CASH_ON_DELIVERY;
            $previous = $user->orders()->where('idempotency_key', $key)->first();

            if ($previous) {
                abort_if($previous->delivery_address['id'] !== $data['address_id'], 409,
                    'Cette tentative est déjà associée à une autre adresse.');

                abort_if($previous->payment_method !== $method, 409, 'Cette tentative utilise un autre mode de paiement.');

                return [$previous->load(['items', 'payment']), false];
            }

            abort_if($method === Order::STRIPE_CARD && ! $stripe->enabled(), 503, 'Le paiement Stripe de test n’est pas configuré.');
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

            $total = $subtotal->plus(Order::SHIPPING_FEE);
            $minor = $total->multipliedBy(100);
            if ($method === Order::STRIPE_CARD && ($minor->isLessThan(1) || $minor->isGreaterThan(99999999))) {
                throw ValidationException::withMessages(['payment_method' => 'Ce montant ne peut pas être payé par carte.']);
            }

            $order = $user->orders()->create([
                'reference' => 'AG-'.Str::ulid(),
                'idempotency_key' => $key,
                'delivery_address' => $address->deliverySnapshot($user->email),
                'subtotal' => (string) $subtotal,
                'shipping_fee' => Order::SHIPPING_FEE,
                'total' => (string) $total,
                'status' => Order::PENDING,
                'payment_method' => $method,
            ]);
            $order->items()->createMany($lines);
            if ($method === Order::STRIPE_CARD) {
                $order->payment()->create([
                    'reference' => (string) Str::uuid(), 'amount_minor' => $minor->toInt(),
                    'currency' => 'mad', 'expires_at' => now()->addHour(),
                ]);
            }

            foreach ($lines as $line) {
                $products[$line['product_id']]->decrement('stock', $line['quantity']);
            }

            $cart->items()->delete();

            return [$order->load(['items', 'payment']), true];
        }, 3);

        return response()->json(['data' => $order], $created ? 201 : 200);
    }

    public function cancel(Request $request, string $id, OrderTransitions $transitions): JsonResponse
    {
        $order = $transitions->apply($request->user()->id, $id, Order::CANCELLED);

        return response()->json(['data' => $order]);
    }
}
