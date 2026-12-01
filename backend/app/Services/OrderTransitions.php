<?php

namespace App\Services;

use App\Models\Order;
use App\Models\Payment;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class OrderTransitions
{
    public const ADMIN = [
        Order::PENDING => [Order::CONFIRMED, Order::CANCELLED],
        Order::CONFIRMED => [Order::SHIPPED, Order::CANCELLED],
        Order::SHIPPED => [Order::DELIVERED],
    ];

    public function apply(int $userId, string $id, string $status, bool $admin = false): Order
    {
        return DB::transaction(function () use ($userId, $id, $status, $admin) {
            $user = User::query()->lockForUpdate()->findOrFail($userId);
            $order = $user->orders()->lockForUpdate()->findOrFail($id);
            $allowed = $admin ? (self::ADMIN[$order->status] ?? [])
                : ($order->status === Order::PENDING ? [Order::CANCELLED] : []);
            abort_unless(in_array($status, $allowed, true), 409, $admin
                ? 'Cette transition de statut est interdite.'
                : 'Seules les commandes en attente peuvent être annulées.');

            if ($order->payment_method === Order::STRIPE_CARD) {
                abort_if($status === Order::CANCELLED, 409, 'Utilisez le parcours de paiement pour annuler ou vérifier le remboursement.');
                $paymentStatus = $order->payment()->lockForUpdate()->first()?->status;
                abort_unless($paymentStatus === Payment::PAID
                    || ($status === Order::DELIVERED && $paymentStatus === Payment::REFUNDED),
                    409, 'Le paiement doit être confirmé avant le traitement.');
            }
            if ($status === Order::CANCELLED) {
                $this->restoreInventory($order);
            }

            $order->status = $status;
            if ($status === Order::DELIVERED) {
                $order->delivered_at = now();
            }
            $order->save();

            return $order->load(['items', 'payment']);
        }, 3);
    }

    public function restoreInventory(Order $order): void
    {
        foreach ($order->items()->orderBy('product_id')->get() as $item) {
            Product::query()->lockForUpdate()->findOrFail($item->product_id)
                ->increment('stock', $item->quantity);
        }
    }
}
