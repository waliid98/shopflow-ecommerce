<?php

namespace App\Services;

use App\Models\Payment;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

class StripeCheckout
{
    public function enabled(): bool
    {
        return str_starts_with((string) config('services.stripe.secret'), 'sk_test_')
            && str_starts_with((string) config('services.stripe.webhook_secret'), 'whsec_')
            && filter_var(config('services.stripe.frontend_url'), FILTER_VALIDATE_URL)
            && in_array(parse_url(config('services.stripe.frontend_url'), PHP_URL_SCHEME), ['http', 'https'], true);
    }

    public function checkCurrency(): void
    {
        $account = $this->get('account');
        $country = $account['country'] ?? '';
        abort_unless(is_string($country) && preg_match('/^[A-Z]{2}$/D', $country)
            && ($account['charges_enabled'] ?? false), 503, 'Le compte Stripe de test ne peut pas encaisser.');
        $spec = $this->get('country_specs/'.$country);
        abort_unless(in_array('mad', $spec['supported_payment_currencies'] ?? [], true), 422,
            'Le MAD ne figure pas dans les devises acceptées par ce compte Stripe de test.');
    }

    public function create(Payment $payment, string $orderReference): array
    {
        $returnUrl = rtrim(config('services.stripe.frontend_url'), '/').'/paiement/'.$payment->order_id;
        $metadata = ['agrinova_payment' => $payment->reference];

        return $this->send(fn () => $this->client()->asForm()->withHeader('Idempotency-Key', 'agrinova-'.$payment->reference)
            ->post('checkout/sessions', [
                'mode' => 'payment',
                'payment_method_types' => ['card'],
                'adaptive_pricing' => ['enabled' => 'false'],
                'client_reference_id' => $orderReference,
                'metadata' => $metadata,
                'payment_intent_data' => ['metadata' => $metadata],
                'expires_at' => $payment->expires_at->timestamp,
                'success_url' => $returnUrl.'/retour',
                'cancel_url' => $returnUrl.'/annulation',
                'line_items' => [[
                    'quantity' => 1,
                    'price_data' => [
                        'currency' => $payment->currency,
                        'unit_amount' => $payment->amount_minor,
                        'product_data' => ['name' => 'Commande AgriNova '.$orderReference],
                    ],
                ]],
            ]));
    }

    public function retrieve(string $session): array
    {
        return $this->get('checkout/sessions/'.$session);
    }

    public function expire(string $session): array
    {
        try {
            $response = $this->client()->asForm()->post('checkout/sessions/'.$session.'/expire');
        } catch (ConnectionException) {
            return $this->retrieve($session);
        }

        return $response->successful() ? $this->json($response->json()) : $this->retrieve($session);
    }

    public function event(Request $request): array
    {
        $secret = (string) config('services.stripe.webhook_secret');
        abort_unless(str_starts_with($secret, 'whsec_'), 503);
        $timestamp = null;
        $signatures = [];
        foreach (explode(',', (string) $request->header('Stripe-Signature')) as $pair) {
            [$key, $value] = array_pad(explode('=', trim($pair), 2), 2, '');
            if ($key === 't' && ctype_digit($value)) {
                $timestamp = (int) $value;
            } elseif ($key === 'v1') {
                $signatures[] = $value;
            }
        }
        abort_if($timestamp === null || abs(now()->timestamp - $timestamp) > 300, 400, 'Signature Stripe invalide.');
        $raw = $request->getContent();
        $expected = hash_hmac('sha256', $timestamp.'.'.$raw, $secret);
        abort_unless(collect($signatures)->contains(fn ($signature) => hash_equals($expected, $signature)), 400, 'Signature Stripe invalide.');

        $event = json_decode($raw, true);
        abort_unless(is_array($event) && ($event['livemode'] ?? null) === false
            && is_string($event['id'] ?? null) && preg_match('/^evt_[A-Za-z0-9_]+$/D', $event['id'])
            && strlen($event['id']) <= 255 && is_string($event['type'] ?? null)
            && is_array($event['data']['object'] ?? null), 400, 'Événement Stripe de test invalide.');

        return $event;
    }

    private function get(string $path): array
    {
        return $this->send(fn () => $this->client()->get($path));
    }

    private function send(callable $request): array
    {
        try {
            $response = $request();
        } catch (ConnectionException) {
            abort(503, 'Stripe est momentanément inaccessible.');
        }

        abort_unless($response->successful(), 503, 'Stripe n’a pas confirmé cette opération de test.');

        return $this->json($response->json());
    }

    private function json(mixed $data): array
    {
        abort_unless(is_array($data), 503, 'Réponse Stripe invalide.');

        return $data;
    }

    private function client(): PendingRequest
    {
        abort_unless($this->enabled(), 503, 'Le paiement Stripe de test n’est pas configuré.');

        return Http::baseUrl('https://api.stripe.com/v1')->withToken(config('services.stripe.secret'))
            ->withHeaders(['Stripe-Version' => '2025-02-24.acacia'])
            ->acceptJson()->connectTimeout(4)->timeout(10)->withoutRedirecting();
    }
}
