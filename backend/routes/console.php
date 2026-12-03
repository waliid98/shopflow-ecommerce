<?php

use App\Models\Payment;
use App\Services\OnlinePayments;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('payments:reconcile', function (OnlinePayments $payments) {
    $failures = 0;
    Payment::query()->where('status', Payment::PENDING)->where('expires_at', '<=', now())
        ->with('order:id,reference')->chunkById(100, function ($batch) use ($payments, &$failures) {
            foreach ($batch as $payment) {
                try {
                    $payments->reconcile($payment);
                } catch (Throwable $error) {
                    $failures++;
                    $this->warn('Réservation à vérifier pour la commande '.$payment->order_id.' (code '.$error->getCode().').');
                }
            }
        });

    return $failures ? 1 : 0;
})->purpose('Réconcilier les réservations carte expirées en mode test');

Schedule::command('payments:reconcile')->everyFiveMinutes()->withoutOverlapping();
Schedule::command('sanctum:prune-expired --hours=24')->daily()->withoutOverlapping();
