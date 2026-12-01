<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AdminCustomerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $search = $request->validate(['search' => 'nullable|string|max:160'])['search'] ?? null;
        $customers = User::query()->where('role', User::ROLE_CLIENT)->select(['id', 'name', 'email', 'created_at'])
            ->when($search, fn ($query, $search) => $query->where(fn ($query) => $query->where('name', 'like', '%'.$search.'%')
                ->orWhere('email', 'like', '%'.$search.'%')))
            ->withCount('orders')->latest('id')->paginate(15);

        return response()->json(['data' => $customers]);
    }

    public function show(string $id): JsonResponse
    {
        $customer = User::query()->where('role', User::ROLE_CLIENT)->select(['id', 'name', 'email', 'created_at'])
            ->withCount(['orders', 'orders as delivered_count' => fn ($query) => $query->where('status', Order::DELIVERED)])
            ->findOrFail($id);
        $revenue = $customer->orders()->where('status', Order::DELIVERED)->sum('total');

        return response()->json(['data' => [
            'customer' => $customer,
            'revenue' => AdminDashboardController::money($revenue),
            'orders' => $customer->orders()->select(['id', 'reference', 'status', 'total', 'payment_method', 'created_at'])->with('payment')->latest('id')->paginate(15),
        ]]);
    }
}
