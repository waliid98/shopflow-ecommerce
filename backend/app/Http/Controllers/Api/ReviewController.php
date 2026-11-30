<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Product;
use App\Models\Review;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ReviewController extends Controller
{
    private const RULES = [
        'rating' => 'required|integer:strict|between:1,5',
        'comment' => 'required|string|max:2000',
    ];

    public function index(Request $request, Product $product): JsonResponse
    {
        abort_unless($product->is_active, 404);
        $sort = $request->validate(['sort' => 'nullable|in:recent,highest,lowest'])['sort'] ?? 'recent';
        $query = Review::query()->where('product_id', $product->id);
        $reviews = (clone $query)->approved()->with('user:id,name');
        if ($sort !== 'recent') {
            $reviews->orderBy('rating', $sort === 'highest' ? 'desc' : 'asc');
        }
        $page = $reviews->latest('created_at')->latest('id')->paginate(6)->through(fn (Review $review) => [
            'id' => $review->id,
            'rating' => $review->rating,
            'comment' => $review->comment,
            'author' => Str::limit(Str::before($review->user->name, ' '), 40),
            'verified_purchase' => true,
            'created_at' => $review->created_at,
        ]);

        return response()->json(['data' => ['summary' => Review::statistics($query), 'reviews' => $page]]);
    }

    public function own(Request $request, Product $product): JsonResponse
    {
        $user = $this->client($request);

        return response()->json(['data' => [
            'eligible' => $this->purchased($user, $product->id),
            'review' => $user->reviews()->where('product_id', $product->id)->first(),
        ]]);
    }

    public function store(Request $request, Product $product): JsonResponse
    {
        $client = $this->client($request);
        $data = $request->validate(self::RULES);
        $review = DB::transaction(function () use ($client, $product, $data) {
            $user = User::query()->lockForUpdate()->findOrFail($client->id);
            abort_unless($this->purchased($user, $product->id), 403, 'Le produit doit avoir été livré pour recevoir un avis.');
            abort_if($user->reviews()->where('product_id', $product->id)->exists(), 409, 'Vous avez déjà publié un avis pour ce produit.');

            return $user->reviews()->create($data + ['product_id' => $product->id]);
        }, 3);

        return response()->json(['data' => $review], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $client = $this->client($request);
        $review = DB::transaction(function () use ($client, $request, $id) {
            $review = $client->reviews()->lockForUpdate()->findOrFail($id);
            abort_unless($this->purchased($client, $review->product_id), 403);
            $review->fill($request->validate(self::RULES));
            $review->status = Review::PENDING;
            $review->revision++;
            $review->save();

            return $review;
        }, 3);

        return response()->json(['data' => $review]);
    }

    public function destroy(Request $request, string $id): Response
    {
        $this->client($request)->reviews()->findOrFail($id)->delete();

        return response()->noContent();
    }

    private function client(Request $request): User
    {
        $user = $request->user();
        abort_unless($user->role === User::ROLE_CLIENT, 403);

        return $user;
    }

    private function purchased(User $user, int $productId): bool
    {
        return $user->orders()->where('status', Order::DELIVERED)
            ->whereHas('items', fn ($query) => $query->where('product_id', $productId))->exists();
    }
}
