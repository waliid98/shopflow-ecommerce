<?php

namespace Tests\Unit;

use App\Models\CartItem;
use App\Models\Product;
use PHPUnit\Framework\TestCase;

class CartItemTest extends TestCase
{
    public function test_subtotal_preserves_decimal_precision(): void
    {
        $item = new CartItem(['quantity' => 3]);
        $item->setRelation('product', new Product(['price' => '0.10']));

        $this->assertSame('0.30', (string) $item->subtotal());
    }

    public function test_subtotal_supports_the_full_price_and_quantity_range(): void
    {
        $item = new CartItem(['quantity' => 4294967295]);
        $item->setRelation('product', new Product(['price' => '99999999.99']));

        $this->assertSame('429496729457050327.05', (string) $item->subtotal());
    }
}
