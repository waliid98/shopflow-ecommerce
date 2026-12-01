<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\OrderTransitions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AdminOrderController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => 'nullable|string|max:160',
            'status' => 'nullable|in:pending,confirmed,shipped,delivered,cancelled',
        ]);

        $orders = Order::query()->with(['user:id,name,email', 'payment'])
            ->select(['id', 'user_id', 'reference', 'status', 'total', 'payment_method', 'created_at'])
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($filters['search'] ?? null, fn ($query, $search) => $query->where(fn ($query) => $query
                ->where('reference', 'like', '%'.$search.'%')
                ->orWhereHas('user', fn ($query) => $query->where('name', 'like', '%'.$search.'%')
                    ->orWhere('email', 'like', '%'.$search.'%'))))
            ->latest('id')->paginate(15);

        return response()->json(['data' => $orders]);
    }

    public function show(string $id): JsonResponse
    {
        $order = Order::findOrFail($id);

        return response()->json(['data' => $order->load(['items', 'user:id,name,email', 'payment'])]);
    }

    public function status(Request $request, string $id, OrderTransitions $transitions): JsonResponse
    {
        $order = Order::findOrFail($id);
        $data = $request->validate(['status' => 'required|in:confirmed,shipped,delivered,cancelled']);
        $updated = $transitions->apply($order->user_id, (string) $order->id, $data['status'], admin: true);

        return response()->json(['data' => $updated->load('user:id,name,email')]);
    }
}
