<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class OnlinePaymentTest extends TestCase
{
    use RefreshDatabase;

    private const WEBHOOK_SECRET = 'whsec_agrinova_local_fixture';

    public function createApplication()
    {
        $app = parent::createApplication();
        if (! $app->environment('testing')
            || $app['config']->get('database.default') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $app['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('Payment tests require SQLite in memory.');
        }

        return $app;
    }

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'services.stripe.secret' => 'sk_test_agrinova_fake',
            'services.stripe.webhook_secret' => self::WEBHOOK_SECRET,
            'services.stripe.frontend_url' => 'http://127.0.0.1:5173',
        ]);
        Http::preventStrayRequests();
    }

    public function test_card_checkout_reserves_once_and_uses_server_amount_and_stable_stripe_key(): void
    {
        [$user, $product, $payload] = $this->cart();
        $this->actingAs($user, 'sanctum');
        $order = $this->postJson('/api/orders', $payload + ['total' => '0.01', 'amount_minor' => 1, 'currency' => 'usd'])
            ->assertCreated()->assertJsonPath('data.total', '25.50')->assertJsonPath('data.payment.amount_minor', 2550)
            ->assertJsonPath('data.payment.currency', 'mad')->assertJsonPath('data.payment.status', 'pending')->json('data');
        $id = $order['id'];
        $payment = Payment::where('order_id', $id)->firstOrFail();
        $this->assertSame(8, $product->fresh()->stock);
        $this->postJson('/api/orders', $payload)->assertOk()->assertJsonPath('data.id', $id);
        $this->postJson('/api/orders', array_replace($payload, ['payment_method' => Order::CASH_ON_DELIVERY]))->assertConflict();
        $this->postJson('/api/orders', array_replace($payload, ['idempotency_key' => (string) Str::uuid()]))->assertUnprocessable();

        $attempts = [];
        $this->stripe($payment, function (Request $request) use (&$attempts, $payment) {
            $attempts[] = [$request->header('Idempotency-Key')[0], $request->data()];

            return count($attempts) === 1 ? Http::response([], 503) : Http::response($this->stripeSession($payment));
        });
        $url = "/api/orders/{$id}/payment/session";
        $this->postJson($url)->assertServiceUnavailable();
        $this->postJson($url, ['amount' => 1])->assertOk()->assertJsonPath('data.url', 'https://checkout.stripe.com/test-checkout');
        $this->postJson($url)->assertOk();
        $this->assertCount(2, $attempts);
        $this->assertSame($attempts[0], $attempts[1]);
        $this->assertSame('agrinova-'.$payment->reference, $attempts[0][0]);
        $this->assertSame(2550, (int) $attempts[0][1]['line_items'][0]['price_data']['unit_amount']);
        $this->assertSame('mad', $attempts[0][1]['line_items'][0]['price_data']['currency']);
        $this->assertSame(['card'], $attempts[0][1]['payment_method_types']);
        $this->assertDatabaseCount('payments', 1);
        $this->assertSame(8, $product->fresh()->stock);
    }

    public function test_webhook_signature_amount_duplicates_and_administration_gate(): void
    {
        [$user, $product, $payment] = $this->reserve();
        $this->start($payment);
        $this->getJson('/api/orders/'.$payment->order_id.'/payment?status=paid')
            ->assertOk()->assertJsonPath('data.payment.status', 'pending')->assertJsonMissingPath('data.payment.stripe_session_id');
        $admin = User::factory()->create();
        $admin->forceFill(['role' => User::ROLE_ADMIN])->save();
        $this->actingAs($admin, 'sanctum');
        $status = '/api/admin/orders/'.$payment->order_id.'/status';
        $this->patchJson($status, ['status' => 'confirmed'])->assertConflict();

        $paid = $this->stripeSession($payment, 'complete', 'paid');
        $this->event('evt_paid', 'checkout.session.completed', $paid, signature: 'bad')->assertBadRequest();
        $this->event('evt_paid', 'checkout.session.completed', $paid, offset: -301)->assertBadRequest();
        $this->event('evt_live', 'checkout.session.completed', $paid, live: true)->assertBadRequest();
        $this->event('evt_paid', 'checkout.session.completed', array_replace($paid, ['amount_total' => 1]))->assertUnprocessable();
        $this->event('evt_paid', 'checkout.session.completed', array_replace($paid, ['currency' => 'usd']))->assertUnprocessable();
        $this->assertDatabaseCount('stripe_webhook_events', 0);
        $this->event('evt_paid', 'checkout.session.completed', $paid)->assertOk();
        $this->event('evt_paid', 'checkout.session.completed', $paid)->assertOk();
        $this->event('evt_paid_again', 'checkout.session.completed', $paid)->assertOk();
        $this->event('evt_late_expired', 'checkout.session.expired', $this->stripeSession($payment, 'expired'))->assertOk();
        $this->assertDatabaseCount('stripe_webhook_events', 3);
        $this->assertSame(Payment::PAID, $payment->fresh()->status);
        $this->patchJson($status, ['status' => 'confirmed'])->assertOk()->assertJsonPath('data.payment.status', 'paid');
        $this->patchJson($status, ['status' => 'cancelled'])->assertConflict();
        $this->assertSame(8, $product->fresh()->stock);
        $this->actingAs($user, 'sanctum');
        $this->postJson('/api/orders/'.$payment->order_id.'/payment/session')->assertConflict();
    }

    public function test_declined_attempt_retains_inventory_until_session_expires_and_restores_once(): void
    {
        [, $product, $payment] = $this->reserve();
        $this->start($payment);
        $this->event('evt_declined', 'payment_intent.payment_failed', [
            'id' => 'pi_fake_'.$payment->id, 'currency' => 'mad', 'amount' => 2550,
            'livemode' => false, 'metadata' => ['agrinova_payment' => $payment->reference],
        ])->assertOk();
        $this->assertSame(Payment::PENDING, $payment->fresh()->status);
        $this->assertNotNull($payment->fresh()->failed_at);
        $this->assertSame(8, $product->fresh()->stock);
        $expired = $this->stripeSession($payment, 'expired');
        $this->event('evt_expired', 'checkout.session.expired', $expired)->assertOk();
        $this->event('evt_expired_duplicate', 'checkout.session.expired', $expired)->assertOk();
        $this->assertSame(Payment::FAILED, $payment->fresh()->status);
        $this->assertSame(Order::CANCELLED, $payment->fresh()->order->status);
        $this->assertSame(10, $product->fresh()->stock);
    }

    public function test_owner_cancellation_explicitly_expires_session_and_handles_paid_race(): void
    {
        [$user, $product, $payment] = $this->reserve();
        $this->start($payment);
        $path = '/api/orders/'.$payment->order_id.'/payment';
        $this->actingAs(User::factory()->create(), 'sanctum');
        $this->getJson($path)->assertNotFound();
        $this->postJson($path.'/session')->assertNotFound();
        $this->postJson($path.'/cancel')->assertNotFound();
        $this->actingAs($user, 'sanctum');
        $this->patchJson('/api/orders/'.$payment->order_id.'/cancel')->assertConflict();

        $this->stripe($payment, null, $this->stripeSession($payment, 'expired'));
        $this->postJson($path.'/cancel')->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->postJson($path.'/cancel')->assertOk();
        $this->assertSame(10, $product->fresh()->stock);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/expire'));

        [, $other, $raced] = $this->reserve();
        $this->start($raced);
        $this->stripe($raced, null, [], $this->stripeSession($raced, 'complete', 'paid'));
        $this->postJson('/api/orders/'.$raced->order_id.'/payment/cancel')->assertConflict();
        $this->assertSame(Payment::PAID, $raced->fresh()->status);
        $this->assertSame(8, $other->fresh()->stock);
    }

    public function test_full_refund_is_idempotent_even_before_the_checkout_event(): void
    {
        [, $product, $payment] = $this->reserve();
        $this->start($payment);
        $refund = [
            'payment_intent' => 'pi_fake_'.$payment->id, 'amount' => 2550, 'amount_refunded' => 2550, 'currency' => 'mad',
            'refunded' => true, 'livemode' => false, 'metadata' => ['agrinova_payment' => $payment->reference],
        ];
        $this->event('evt_refund_partial', 'charge.refunded', array_replace($refund, ['amount_refunded' => 100, 'refunded' => false]))->assertOk();
        $this->assertSame(8, $product->fresh()->stock);
        $this->event('evt_refund', 'charge.refunded', $refund)->assertOk();
        $this->event('evt_refund', 'charge.refunded', $refund)->assertOk();
        $this->event('evt_paid_later', 'checkout.session.completed', $this->stripeSession($payment, 'complete', 'paid'))->assertOk();
        $this->assertSame(Payment::REFUNDED, $payment->fresh()->status);
        $this->assertSame(Order::CANCELLED, $payment->fresh()->order->status);
        $this->assertSame(10, $product->fresh()->stock);
    }

    public function test_reconciliation_releases_unstarted_reservation_and_verifies_country_currency(): void
    {
        [, $product, $payment] = $this->reserve();
        Http::fake([
            'https://api.stripe.com/v1/account' => Http::response(['country' => 'FR', 'charges_enabled' => true]),
            'https://api.stripe.com/v1/country_specs/FR' => Http::response(['supported_payment_currencies' => ['eur']]),
        ]);
        $this->postJson('/api/orders/'.$payment->order_id.'/payment/session')->assertUnprocessable();
        $this->assertNull($payment->fresh()->started_at);
        $this->travel(61)->minutes();
        $this->artisan('payments:reconcile')->assertSuccessful();
        $this->assertSame(Payment::CANCELLED, $payment->fresh()->status);
        $this->assertSame(10, $product->fresh()->stock);
    }

    public function test_an_uncertain_session_holds_stock_until_its_expiration_is_confirmed(): void
    {
        [, $product, $payment] = $this->reserve();
        $this->stripe($payment, fn () => Http::response([], 503));
        $path = '/api/orders/'.$payment->order_id.'/payment';
        $this->postJson($path.'/session')->assertServiceUnavailable();
        $this->postJson($path.'/cancel')->assertConflict();
        $this->assertSame(8, $product->fresh()->stock);

        $this->travel(61)->minutes();
        $this->artisan('payments:reconcile')->assertFailed();
        $this->assertSame(Payment::PENDING, $payment->fresh()->status);
        $this->assertSame(8, $product->fresh()->stock);
        $this->stripe($payment, fn () => Http::response($this->stripeSession($payment, 'expired')));
        $this->artisan('payments:reconcile')->assertSuccessful();
        $this->assertSame(Payment::CANCELLED, $payment->fresh()->status);
        $this->assertSame(10, $product->fresh()->stock);
    }

    public function test_a_refund_after_shipping_preserves_inventory_and_delivery_tracking(): void
    {
        [, $product, $payment] = $this->reserve();
        $this->start($payment);
        $this->event('evt_paid', 'checkout.session.completed', $this->stripeSession($payment, 'complete', 'paid'))->assertOk();
        $admin = User::factory()->create();
        $admin->forceFill(['role' => User::ROLE_ADMIN])->save();
        $this->actingAs($admin, 'sanctum');
        $status = '/api/admin/orders/'.$payment->order_id.'/status';
        $this->patchJson($status, ['status' => 'confirmed'])->assertOk();
        $this->patchJson($status, ['status' => 'shipped'])->assertOk();
        $this->event('evt_refunded', 'charge.refunded', [
            'payment_intent' => 'pi_fake_'.$payment->id, 'amount' => 2550, 'amount_refunded' => 2550,
            'currency' => 'mad', 'refunded' => true, 'livemode' => false,
            'metadata' => ['agrinova_payment' => $payment->reference],
        ])->assertOk();
        $this->assertSame(Payment::REFUNDED, $payment->fresh()->status);
        $this->assertSame(Order::SHIPPED, $payment->fresh()->order->status);
        $this->patchJson($status, ['status' => 'delivered'])->assertOk();
        $this->assertSame(8, $product->fresh()->stock);
    }

    public function test_missing_or_live_configuration_keeps_card_disabled_and_preserves_cod(): void
    {
        [$user, $product, $payload] = $this->cart();
        $this->actingAs($user, 'sanctum');
        config(['services.stripe.secret' => 'sk_live_prohibited']);
        $this->getJson('/api/payment-options')->assertJsonPath('data.stripe_test_enabled', false);
        $this->postJson('/api/orders', $payload)->assertServiceUnavailable();
        $this->assertSame(10, $product->fresh()->stock);
        $this->postJson('/api/orders', array_replace($payload, ['payment_method' => 'card']))->assertUnprocessable();
        $this->postJson('/api/orders', array_replace($payload, ['payment_method' => Order::CASH_ON_DELIVERY]))
            ->assertCreated()->assertJsonPath('data.payment', null);
        Http::assertNothingSent();
    }

    private function cart(): array
    {
        $user = User::factory()->create()->refresh();
        $product = Category::create(['name' => 'Irrigation', 'slug' => (string) Str::uuid()])->products()->create([
            'name' => 'Kit irrigation', 'slug' => (string) Str::uuid(), 'price' => '12.75', 'stock' => 10,
        ])->refresh();
        $address = $user->addresses()->create([
            'recipient' => 'Client de test', 'phone' => '+212612345678',
            'line1' => '10 rue des Champs', 'city' => 'Rabat', 'postal_code' => '01000',
        ]);
        $this->actingAs($user, 'sanctum')->postJson('/api/cart/items', ['product_id' => $product->id, 'quantity' => 2])->assertOk();

        return [$user, $product, ['address_id' => $address->id, 'idempotency_key' => (string) Str::uuid(), 'payment_method' => Order::STRIPE_CARD]];
    }

    private function reserve(): array
    {
        [$user, $product, $payload] = $this->cart();
        $id = $this->postJson('/api/orders', $payload)->assertCreated()->json('data.id');

        return [$user, $product, Payment::where('order_id', $id)->firstOrFail()];
    }

    private function start(Payment $payment): void
    {
        $this->stripe($payment, fn () => Http::response($this->stripeSession($payment)));
        $this->postJson('/api/orders/'.$payment->order_id.'/payment/session')->assertOk();
    }

    private function stripe(Payment $payment, ?callable $create, ?array $expire = null, ?array $retrieve = null): void
    {
        Http::swap(new Factory);
        Http::preventStrayRequests();
        Http::fake(function (Request $request) use ($payment, $create, $expire, $retrieve) {
            return match (parse_url($request->url(), PHP_URL_PATH)) {
                '/v1/account' => Http::response(['country' => 'FR', 'charges_enabled' => true]),
                '/v1/country_specs/FR' => Http::response(['supported_payment_currencies' => ['eur', 'mad']]),
                '/v1/checkout/sessions' => $create ? $create($request) : Http::response([], 500),
                '/v1/checkout/sessions/cs_test_local_'.$payment->id.'/expire' => Http::response($expire, $expire ? 200 : 400),
                '/v1/checkout/sessions/cs_test_local_'.$payment->id => Http::response($retrieve ?? $this->stripeSession($payment)),
                default => throw new \RuntimeException('Unexpected Stripe request'),
            };
        });
    }

    private function stripeSession(Payment $payment, string $status = 'open', string $paymentStatus = 'unpaid'): array
    {
        return [
            'id' => 'cs_test_local_'.$payment->id, 'mode' => 'payment', 'livemode' => false, 'status' => $status, 'payment_status' => $paymentStatus,
            'amount_total' => 2550, 'currency' => 'mad', 'client_reference_id' => $payment->order->reference,
            'metadata' => ['agrinova_payment' => $payment->reference],
            'url' => 'https://checkout.stripe.com/test-checkout',
            'payment_intent' => $status === 'open' ? null : 'pi_fake_'.$payment->id,
        ];
    }

    private function event(string $id, string $type, array $object, ?string $signature = null, int $offset = 0, bool $live = false): TestResponse
    {
        $raw = json_encode(['id' => $id, 'livemode' => $live, 'type' => $type, 'data' => ['object' => $object]], JSON_THROW_ON_ERROR);
        $timestamp = now()->timestamp + $offset;
        $signature ??= hash_hmac('sha256', $timestamp.'.'.$raw, self::WEBHOOK_SECRET);

        return $this->call('POST', '/api/stripe/webhook', [], [], [], [
            'HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json',
            'HTTP_STRIPE_SIGNATURE' => "t={$timestamp},v1={$signature}",
        ], $raw);
    }
}
