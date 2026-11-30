<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Address extends Model
{
    protected $fillable = ['recipient', 'phone', 'line1', 'line2', 'city', 'postal_code'];

    protected $hidden = ['user_id'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function deliverySnapshot(string $email): array
    {
        return $this->only(['id', ...$this->getFillable()]) + ['country' => 'MA', 'email' => $email];
    }
}
