<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Review;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class AdminReviewController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => 'nullable|string|max:160',
            'status' => 'nullable|in:pending,approved,rejected',
            'rating' => 'nullable|integer|between:1,5',
        ]);
        $query = Review::query()->with(['product:id,name,is_active', 'user:id,name,email'])
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($filters['rating'] ?? null, fn ($query, $rating) => $query->where('rating', $rating))
            ->when($filters['search'] ?? null, fn ($query, $search) => $query->where(fn ($query) => $query
                ->where('comment', 'like', '%'.$search.'%')
                ->orWhereHas('product', fn ($query) => $query->where('name', 'like', '%'.$search.'%'))
                ->orWhereHas('user', fn ($query) => $query->where('name', 'like', '%'.$search.'%')
                    ->orWhere('email', 'like', '%'.$search.'%'))));
        $statusCounts = Review::query()->selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');

        return response()->json(['data' => [
            'reviews' => $query->latest('id')->paginate(15),
            'summary' => Review::statistics(Review::query()),
            'statuses' => collect([Review::PENDING, Review::APPROVED, Review::REJECTED])
                ->mapWithKeys(fn (string $status) => [$status => (int) ($statusCounts[$status] ?? 0)]),
        ]]);
    }

    public function status(Request $request, string $id): JsonResponse
    {
        $data = $request->validate([
            'status' => 'required|in:approved,rejected',
            'revision' => 'required|integer:strict|min:1',
        ]);
        $review = DB::transaction(function () use ($id, $data) {
            $review = Review::query()->lockForUpdate()->findOrFail($id);
            $this->checkRevision($review, $data['revision']);
            abort_unless($review->status === Review::PENDING, 409, 'Cet avis a déjà été modéré.');
            $review->status = $data['status'];
            $review->revision++;
            $review->save();

            return $review;
        }, 3);

        return response()->json(['data' => $review]);
    }

    public function destroy(Request $request, string $id): Response
    {
        $data = $request->validate(['revision' => 'required|integer:strict|min:1']);
        DB::transaction(function () use ($id, $data) {
            $review = Review::query()->lockForUpdate()->findOrFail($id);
            $this->checkRevision($review, $data['revision']);
            $review->delete();
        }, 3);

        return response()->noContent();
    }

    private function checkRevision(Review $review, int $revision): void
    {
        abort_if($review->revision !== $revision, 409, 'Cet avis a changé. Actualisez la liste avant de continuer.');
    }
}
