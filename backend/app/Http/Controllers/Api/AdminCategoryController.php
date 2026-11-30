<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Category;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AdminCategoryController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $search = $request->validate(['search' => 'nullable|string|max:160'])['search'] ?? null;
        $categories = Category::query()->withCount('products')
            ->when($search, fn ($query, $search) => $query->where('name', 'like', '%'.$search.'%'))
            ->orderBy('name')->orderBy('id')->paginate(20);

        return response()->json(['data' => $categories]);
    }

    public function store(Request $request): JsonResponse
    {
        $category = new Category;

        return response()->json(['data' => $this->save($request, $category)], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return response()->json(['data' => $this->save($request, Category::findOrFail($id))]);
    }

    public function destroy(string $id): Response
    {
        DB::transaction(function () use ($id) {
            $category = Category::query()->lockForUpdate()->findOrFail($id);
            abort_if($category->products()->exists(), 409, 'Cette catégorie contient des produits, actifs ou archivés.');
            $category->delete();
        }, 3);

        return response()->noContent();
    }

    private function save(Request $request, Category $category): Category
    {
        $required = $category->exists ? 'sometimes|required' : 'required';
        $category->fill($request->validate([
            'name' => $required.'|string|max:255',
            'slug' => [...explode('|', $required), 'string', 'max:255', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', Rule::unique('categories')->ignore($category)],
            'description' => 'nullable|string|max:12000',
        ]))->save();

        return $category->loadCount('products');
    }
}
