<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;
use Laravel\Sanctum\PersonalAccessToken;

class AuthController extends Controller
{
    public function register(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => [
                'bail', 'required', 'string', 'confirmed', Password::min(8),
                function (string $attribute, string $value, Closure $fail): void {
                    if (strlen($value) > 72 || str_contains($value, "\0")) {
                        $fail('The password must be at most 72 bytes and contain no null bytes.');
                    }
                },
            ],
            'role' => ['missing'],
        ]);

        return DB::transaction(function () use ($credentials) {
            $user = new User($credentials);
            $user->role = User::ROLE_CLIENT;
            $user->save();

            return $this->tokenResponse($user, 201);
        });
    }

    public function login(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string', 'max:4096'],
        ]);

        $authenticated = Auth::guard('web')->once($credentials);
        abort_unless($authenticated, 401, 'Invalid credentials.');

        return $this->tokenResponse(Auth::guard('web')->user());
    }

    public function logout(Request $request): Response
    {
        $token = $request->user()->currentAccessToken();
        abort_unless($token instanceof PersonalAccessToken, 401);
        $token->delete();

        return response()->noContent();
    }

    private function tokenResponse(User $user, int $status = 200): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'user' => $user,
                'token' => $user->createToken('shopflow-api')->plainTextToken,
                'token_type' => 'Bearer',
            ],
        ], $status)->header('Cache-Control', 'no-store');
    }
}
