<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Order extends Model
{
    public const PENDING = 'pending';

    public const CONFIRMED = 'confirmed';

    public const SHIPPED = 'shipped';

    public const DELIVERED = 'delivered';

    public const CANCELLED = 'cancelled';

    public const CASH_ON_DELIVERY = 'cash_on_delivery';

    public const STRIPE_CARD = 'stripe_card';

    public const SHIPPING_FEE = '0.00';

    protected $fillable = [
        'reference', 'idempotency_key', 'delivery_address', 'subtotal',
        'shipping_fee', 'total', 'status', 'payment_method',
    ];

    protected $hidden = ['user_id', 'idempotency_key'];

    protected function casts(): array
    {
        return [
            'delivery_address' => 'array',
            'delivered_at' => 'datetime',
            'subtotal' => 'decimal:2',
            'shipping_fee' => 'decimal:2',
            'total' => 'decimal:2',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function payment(): HasOne
    {
        return $this->hasOne(Payment::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }
}
