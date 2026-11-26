<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function createApplication()
    {
        $app = parent::createApplication();

        if (! $app->environment('testing')
            || $app['config']->get('database.default') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.driver') !== 'sqlite'
            || $app['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $app['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('Authentication tests require SQLite in memory.');
        }

        return $app;
    }

    public function test_registration_creates_a_client_with_a_usable_token(): void
    {
        $response = $this->postJson('/api/register', $this->registrationData())
            ->assertCreated()
            ->assertJsonPath('data.user.role', 'client')
            ->assertJsonPath('data.token_type', 'Bearer')
            ->assertJsonMissingPath('data.user.password');

        $user = User::where('email', 'client@example.com')->firstOrFail();
        $this->assertTrue(Hash::check('shopflow-password', $user->password));

        $this->withToken($response->json('data.token'))->getJson('/api/user')
            ->assertOk()->assertJsonPath('id', $user->id);
    }

    public function test_registration_validates_fields_and_rejects_a_role(): void
    {
        $this->postJson('/api/register', [
            'name' => '',
            'email' => 'invalid',
            'password' => 'short',
            'role' => 'admin',
        ])->assertUnprocessable()->assertJsonValidationErrors(['name', 'email', 'password', 'role']);

        $this->postJson('/api/register', [
            ...$this->registrationData(),
            'password' => str_repeat('x', 73),
            'password_confirmation' => str_repeat('x', 73),
        ])->assertUnprocessable()->assertJsonValidationErrors('password');

        $this->assertDatabaseCount('users', 0);
        User::factory()->create(['email' => 'client@example.com']);

        $this->postJson('/api/register', $this->registrationData())
            ->assertUnprocessable()->assertJsonValidationErrors('email');
    }

    public function test_login_issues_a_usable_token(): void
    {
        $user = User::factory()->create();
        $response = $this->postJson('/api/login', ['email' => $user->email, 'password' => 'password'])
            ->assertOk()->assertJsonPath('data.user.role', 'client');

        $this->app['auth']->forgetGuards();
        $this->withToken($response->json('data.token'))->getJson('/api/user')
            ->assertOk()->assertJsonPath('id', $user->id);
    }

    public function test_login_rejects_invalid_fields_and_credentials(): void
    {
        $user = User::factory()->create();

        $this->postJson('/api/login', ['email' => 'invalid'])
            ->assertUnprocessable()->assertJsonValidationErrors(['email', 'password']);

        $this->postJson('/api/login', ['email' => $user->email, 'password' => 'wrong'])
            ->assertUnauthorized();

        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_logout_revokes_only_the_current_token(): void
    {
        $user = User::factory()->create();
        $first = $user->createToken('first');
        $second = $user->createToken('second');

        $this->withToken($first->plainTextToken)->postJson('/api/logout')->assertNoContent();
        $this->assertDatabaseMissing('personal_access_tokens', ['id' => $first->accessToken->id]);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/user')->assertUnauthorized();

        $this->app['auth']->forgetGuards();
        $this->withToken($second->plainTextToken)->getJson('/api/user')->assertOk();
    }

    public function test_login_limits_repeated_attempts(): void
    {
        $credentials = ['email' => 'unknown@example.com', 'password' => 'wrong'];

        for ($attempt = 0; $attempt < 5; $attempt++) {
            $this->postJson('/api/login', $credentials)->assertUnauthorized();
        }

        $this->postJson('/api/login', $credentials)->assertTooManyRequests();
    }

    public function test_catalog_is_public_and_account_routes_require_a_token(): void
    {
        $this->getJson('/api/categories')->assertOk();
        $this->getJson('/api/products')->assertOk();
        $this->getJson('/api/user')->assertUnauthorized();
        $this->postJson('/api/logout')->assertUnauthorized();
        $this->getJson('/api/admin/user')->assertUnauthorized();
    }

    public function test_admin_route_checks_the_role(): void
    {
        $client = User::factory()->create();
        $admin = User::factory()->create(['role' => User::ROLE_ADMIN]);

        $this->withToken($client->createToken('client')->plainTextToken)
            ->getJson('/api/admin/user')->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->withToken($admin->createToken('admin')->plainTextToken)
            ->getJson('/api/admin/user')->assertOk()->assertJsonPath('role', 'admin');
    }

    private function registrationData(): array
    {
        return [
            'name' => 'ShopFlow Client',
            'email' => 'client@example.com',
            'password' => 'shopflow-password',
            'password_confirmation' => 'shopflow-password',
        ];
    }
}
