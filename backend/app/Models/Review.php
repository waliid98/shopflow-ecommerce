<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Review extends Model
{
    public const PENDING = 'pending';

    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    protected $fillable = ['product_id', 'rating', 'comment'];

    protected $attributes = ['status' => self::PENDING, 'revision' => 1];

    protected function casts(): array
    {
        return ['rating' => 'integer', 'revision' => 'integer'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function scopeApproved(Builder $query): Builder
    {
        return $query->where('status', self::APPROVED);
    }

    public static function statistics(Builder $query): array
    {
        $counts = $query->approved()->selectRaw('rating, COUNT(*) AS rating_count')->groupBy('rating')->pluck('rating_count', 'rating');
        $distribution = [];
        $sum = 0;
        for ($rating = 1; $rating <= 5; $rating++) {
            $count = (int) ($counts[$rating] ?? 0);
            $distribution[$rating] = $count;
            $sum += $count * $rating;
        }
        $count = array_sum($distribution);

        return ['average' => $count ? round($sum / $count, 2) : null, 'count' => $count, 'distribution' => $distribution];
    }
}
