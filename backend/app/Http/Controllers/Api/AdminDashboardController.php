<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Product;
use App\Models\Review;
use App\Models\User;
use Brick\Math\BigDecimal;
use Brick\Math\RoundingMode;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class AdminDashboardController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $delivered = Order::query()->where('status', Order::DELIVERED);
        $products = Product::query()->whereNull('archived_at');
        $today = now('UTC')->startOfDay();
        $start = $today->copy()->subDays(13);
        $date = 'DATE(COALESCE(delivered_at, updated_at))';
        $totals = (clone $delivered)
            ->whereRaw('COALESCE(delivered_at, updated_at) >= ?', [$start])
            ->whereRaw('COALESCE(delivered_at, updated_at) < ?', [$today->copy()->addDay()])
            ->selectRaw("$date as day, SUM(total) as amount")
            ->groupByRaw($date)->pluck('amount', 'day');
        $sales = [];
        for ($day = $start->copy(); $day <= $today; $day->addDay()) {
            $key = $day->toDateString();
            $sales[] = ['date' => $key, 'total' => self::money($totals[$key] ?? 0)];
        }
        $top = DB::table('order_items')->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->join('products', 'products.id', '=', 'order_items.product_id')
            ->where('orders.status', Order::DELIVERED)
            ->selectRaw('products.id, products.name, SUM(order_items.quantity) as quantity')
            ->groupBy('products.id', 'products.name')->orderByDesc('quantity')->orderBy('products.id')->limit(5)->get();
        $orderMetrics = Order::query()
            ->selectRaw('COUNT(*) AS total_count, COUNT(CASE WHEN status = ? THEN 1 END) AS pending_count', [Order::PENDING])
            ->selectRaw('SUM(CASE WHEN status = ? THEN total ELSE 0 END) AS revenue', [Order::DELIVERED])
            ->first();
        $productMetrics = (clone $products)->selectRaw(
            'COUNT(*) AS total_count, COUNT(CASE WHEN stock = 0 THEN 1 END) AS out_of_stock,
            COUNT(CASE WHEN stock BETWEEN 1 AND ? THEN 1 END) AS low_stock',
            [AdminProductController::LOW_STOCK],
        )->first();

        return response()->json(['data' => [
            'metrics' => [
                'revenue' => self::money($orderMetrics->revenue ?? 0),
                'orders' => (int) $orderMetrics->total_count,
                'customers' => User::where('role', User::ROLE_CLIENT)->count(),
                'products' => (int) $productMetrics->total_count,
                'pending' => (int) $orderMetrics->pending_count,
                'pending_reviews' => Review::where('status', Review::PENDING)->count(),
                'out_of_stock' => (int) $productMetrics->out_of_stock,
                'low_stock' => (int) $productMetrics->low_stock,
            ],
            'sales' => $sales,
            'recent_orders' => Order::query()->select(['id', 'user_id', 'reference', 'status', 'total', 'payment_method', 'created_at'])
                ->with(['user:id,name', 'payment'])->latest('id')->limit(5)->get(),
            'top_products' => $top,
            'stock_alerts' => $products->where('stock', '<=', AdminProductController::LOW_STOCK)
                ->orderBy('stock')->orderBy('id')->limit(6)->get(['id', 'name', 'stock']),
        ]]);
    }

    public static function money(mixed $amount): string
    {
        return (string) BigDecimal::of((string) $amount)->toScale(2, RoundingMode::HalfUp);
    }
}
