<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\OnlinePayments;
use App\Services\StripeCheckout;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PaymentController extends Controller
{
    public function options(StripeCheckout $stripe): JsonResponse
    {
        return response()->json(['data' => ['stripe_test_enabled' => $stripe->enabled()]]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $order = $request->user()->orders()->with('payment')->findOrFail($id);
        abort_unless($order->payment, 404);

        return response()->json(['data' => $order]);
    }

    public function start(Request $request, string $id, OnlinePayments $payments): JsonResponse
    {
        $order = $request->user()->orders()->findOrFail($id);

        return response()->json(['data' => $payments->start($order)]);
    }

    public function cancel(Request $request, string $id, OnlinePayments $payments): JsonResponse
    {
        $order = $request->user()->orders()->findOrFail($id);

        return response()->json(['data' => $payments->cancel($order)]);
    }

    public function webhook(Request $request, StripeCheckout $stripe, OnlinePayments $payments): JsonResponse
    {
        $payments->webhook($stripe->event($request));

        return response()->json(['received' => true]);
    }
}
