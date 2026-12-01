<?php

namespace App\Services;

use App\Models\Order;
use App\Models\Payment;
use Illuminate\Support\Facades\DB;

class OnlinePayments
{
    public function __construct(private StripeCheckout $stripe, private OrderTransitions $transitions) {}

    public function start(Order $order): array
    {
        $payment = $order->payment()->firstOrFail();
        abort_unless($payment->status === Payment::PENDING, 409, 'Ce paiement est déjà clôturé.');

        if (! $payment->stripe_session_id) {
            $this->stripe->checkCurrency();
        }

        $payment = $this->locked($order->id, function (Order $locked, Payment $payment) {
            abort_unless($locked->status === Order::PENDING && $payment->status === Payment::PENDING, 409, 'Ce paiement est déjà clôturé.');
            if (! $payment->stripe_session_id) {
                abort_if($payment->expires_at->lessThan(now()->addMinutes(31)), 409,
                    'Le délai de démarrage est dépassé. Annulez la réservation si elle n’a pas été ouverte.');
                if (! $payment->started_at) {
                    $payment->started_at = now();
                    $payment->save();
                }
            }

            return $payment;
        });

        $session = $payment->stripe_session_id
            ? $this->stripe->retrieve($payment->stripe_session_id)
            : $this->stripe->create($payment, $order->reference);
        $payment = $this->locked($order->id, fn (Order $order, Payment $payment) => $this->session($order, $payment, $session));

        $url = $session['url'] ?? null;
        abort_unless($payment->status === Payment::PENDING && ($session['status'] ?? null) === 'open'
            && is_string($url) && str_starts_with($url, 'https://checkout.stripe.com/'), 409,
            'La session Stripe est clôturée. Consultez le statut du paiement.');

        return ['url' => $url];
    }

    public function cancel(Order $order): Payment
    {
        $payment = $this->locked($order->id, function (Order $order, Payment $payment) {
            if ($payment->status === Payment::PENDING && ! $payment->started_at) {
                $this->close($order, $payment, Payment::CANCELLED);
            }

            return $payment;
        });
        if ($payment->status === Payment::CANCELLED) {
            return $payment;
        }
        abort_unless($payment->status === Payment::PENDING && $payment->stripe_session_id, 409,
            'Le paiement est clôturé ou Stripe doit encore confirmer son état.');

        $session = $this->stripe->expire($payment->stripe_session_id);
        $payment = $this->locked($order->id, fn (Order $order, Payment $payment) => $this->session($order, $payment, $session, cancelled: true));
        abort_unless($payment->status === Payment::CANCELLED, 409, 'Stripe n’a pas annulé cette session.');

        return $payment;
    }

    public function reconcile(Payment $candidate): void
    {
        $payment = $this->locked($candidate->order_id, function (Order $order, Payment $payment) {
            if ($payment->status === Payment::PENDING && ! $payment->started_at && $payment->expires_at->lessThanOrEqualTo(now())) {
                $this->close($order, $payment, Payment::CANCELLED);
            }

            return $payment;
        });
        if ($payment->status !== Payment::PENDING) {
            return;
        }

        abort_if(! $payment->stripe_session_id && $payment->started_at->lessThan(now()->subHours(23)), 409,
            'La session doit être vérifiée dans Stripe avant toute restitution du stock.');

        // Replaying the exact request can recover a lost response while Stripe still retains its idempotency key.
        $session = $payment->stripe_session_id
            ? $this->stripe->retrieve($payment->stripe_session_id)
            : $this->stripe->create($payment, $candidate->order->reference);
        $this->locked($payment->order_id, fn (Order $order, Payment $payment) => $this->session($order, $payment, $session));
    }

    public function webhook(array $event): void
    {
        $type = $event['type'];
        if (! in_array($type, [
            'checkout.session.completed', 'checkout.session.expired', 'checkout.session.async_payment_succeeded',
            'checkout.session.async_payment_failed', 'payment_intent.payment_failed', 'charge.refunded',
        ], true)) {
            return;
        }

        $object = $event['data']['object'];
        $reference = $object['metadata']['agrinova_payment'] ?? null;
        if (! is_string($reference) || ! preg_match('/^[a-f0-9-]{36}$/D', $reference)) {
            return;
        }
        $candidate = Payment::query()->where('reference', $reference)->first();
        if (! $candidate) {
            return;
        }

        $this->locked($candidate->order_id, function (Order $order, Payment $payment) use ($event, $type, $object) {
            $inserted = DB::table('stripe_webhook_events')->insertOrIgnore(['id' => $event['id'], 'created_at' => now()]);
            if (! $inserted) {
                return;
            }

            if (str_starts_with($type, 'checkout.session.')) {
                $this->session($order, $payment, $object, failed: $type === 'checkout.session.async_payment_failed');

                return;
            }

            $intent = $type === 'payment_intent.payment_failed' ? ($object['id'] ?? null) : ($object['payment_intent'] ?? null);
            $this->verifyAmount($payment, $object['amount'] ?? null, $object['currency'] ?? null, $object['livemode'] ?? null);
            abort_unless($payment->started_at, 422, 'Ce paiement n’a pas été démarré.');
            $this->bindIntent($payment, $intent);

            if ($type === 'payment_intent.payment_failed' && $payment->status === Payment::PENDING) {
                $payment->failed_at = now();
                $payment->save();
            } elseif ($type === 'charge.refunded' && ($object['refunded'] ?? false) === true
                && ($object['amount_refunded'] ?? null) === $payment->amount_minor
                && in_array($payment->status, [Payment::PENDING, Payment::PAID], true)) {
                $this->close($order, $payment, Payment::REFUNDED);
            }
        });
    }

    private function locked(int $orderId, callable $operation): mixed
    {
        return DB::transaction(function () use ($orderId, $operation) {
            $order = Order::query()->lockForUpdate()->findOrFail($orderId);
            $payment = $order->payment()->lockForUpdate()->firstOrFail();

            return $operation($order, $payment);
        }, 3);
    }

    private function session(Order $order, Payment $payment, array $session, bool $cancelled = false, bool $failed = false): Payment
    {
        $this->verifyAmount($payment, $session['amount_total'] ?? null, $session['currency'] ?? null, $session['livemode'] ?? null);
        $id = $session['id'] ?? null;
        abort_unless($payment->started_at && is_string($id) && strlen($id) <= 255
            && preg_match('/^cs_test_[A-Za-z0-9_]+$/D', $id) && ($session['mode'] ?? null) === 'payment'
            && ($session['metadata']['agrinova_payment'] ?? null) === $payment->reference
            && ($session['client_reference_id'] ?? null) === $order->reference
            && (! $payment->stripe_session_id || $payment->stripe_session_id === $id), 422, 'Session Stripe incohérente.');

        $payment->stripe_session_id = $id;
        if (isset($session['payment_intent'])) {
            $this->bindIntent($payment, $session['payment_intent']);
        }

        $status = $session['status'] ?? null;
        $paymentStatus = $session['payment_status'] ?? null;
        if ($status === 'complete' && $paymentStatus === 'paid') {
            abort_unless($payment->stripe_intent_id, 422, 'Identifiant du paiement Stripe absent.');
            abort_if(in_array($payment->status, [Payment::CANCELLED, Payment::FAILED], true), 409, 'Paiement reçu après clôture de la réservation.');
            if ($payment->status === Payment::PENDING) {
                $payment->status = Payment::PAID;
                $payment->paid_at = now();
            }
        } elseif ($payment->status === Payment::PENDING && $paymentStatus === 'unpaid') {
            if ($status === 'expired') {
                $this->close($order, $payment, ! $cancelled && $payment->failed_at ? Payment::FAILED : Payment::CANCELLED);
            } elseif ($failed && $status === 'complete') {
                $this->close($order, $payment, Payment::FAILED);
            }
        }
        $payment->save();

        return $payment;
    }

    private function verifyAmount(Payment $payment, mixed $amount, mixed $currency, mixed $live): void
    {
        abort_unless($live === false && $amount === $payment->amount_minor
            && $currency === $payment->currency, 422, 'Le mode, le montant ou la devise Stripe ne correspondent pas.');
    }

    private function bindIntent(Payment $payment, mixed $intent): void
    {
        abort_unless(is_string($intent) && strlen($intent) <= 255 && preg_match('/^pi_[A-Za-z0-9_]+$/D', $intent)
            && (! $payment->stripe_intent_id || $payment->stripe_intent_id === $intent), 422, 'Paiement Stripe incohérent.');
        $payment->stripe_intent_id = $intent;
    }

    private function close(Order $order, Payment $payment, string $status): void
    {
        if (in_array($order->status, [Order::PENDING, Order::CONFIRMED], true)) {
            $this->transitions->restoreInventory($order);
            $order->update(['status' => Order::CANCELLED]);
        }
        $payment->status = $status;
        if ($status === Payment::FAILED && ! $payment->failed_at) {
            $payment->failed_at = now();
        }
        $payment->save();
    }
}
