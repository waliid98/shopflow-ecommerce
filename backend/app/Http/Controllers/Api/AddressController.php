<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class AddressController extends Controller
{
    private const RULES = [
        'recipient' => ['required', 'string', 'max:120'],
        'phone' => ['required', 'string', 'max:24', 'regex:/^\+?[0-9](?:[ ().-]*[0-9]){7,14}$/D'],
        'line1' => ['required', 'string', 'max:180'],
        'line2' => ['nullable', 'string', 'max:180'],
        'city' => ['required', 'string', 'max:100'],
        'postal_code' => ['required', 'string', 'digits:5'],
    ];

    public function index(Request $request): JsonResponse
    {
        return response()->json(['data' => $request->user()->addresses()->latest('id')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $address = $request->user()->addresses()->create($request->validate(self::RULES));

        return response()->json(['data' => $address->refresh()], 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $address = $request->user()->addresses()->findOrFail($id);
        $rules = array_map(fn (array $rules) => ['sometimes', ...$rules], self::RULES);
        $address->update($request->validate($rules));

        return response()->json(['data' => $address->refresh()]);
    }

    public function destroy(Request $request, string $id): Response
    {
        $request->user()->addresses()->findOrFail($id)->delete();

        return response()->noContent();
    }
}
