<?php

namespace Database\Seeders;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class AgricultureDemoSeeder extends Seeder
{
    public function run(): void
    {
        $catalog = [
            ['semences-et-plants', 'Semences et plants', 'semences', 'Semences de tomate', 'Sachet de semences pour préparer des plants de tomates à repiquer au potager.', '39.00', 48],
            ['engrais-et-fertilisants', 'Engrais et fertilisants', 'engrais', 'Fertilisant organique en granulés', 'Sac de 5 kg de granulés pour les cultures maraîchères.', '139.00', 26],
            ['irrigation', 'Irrigation', 'irrigation', 'Kit goutte-à-goutte 25 m', 'Tuyau de 25 m et raccords pour arroser les rangs au pied des plants.', '289.00', 18],
            ['outillage-agricole', 'Outillage agricole', 'outillage', 'Sécateur à lame croissante', 'Sécateur manuel à poignée ergonomique pour tailler les tiges et les jeunes branches.', '159.00', 24],
            ['materiel-et-equipements', 'Matériel et équipements', 'materiel', 'Pulvérisateur dorsal 16 L', 'Pulvérisateur manuel équipé d’une lance réglable et de bretelles ajustables.', '549.00', 9],
            ['serres-et-accessoires', 'Serres et accessoires', 'serres', 'Mini-serre de germination', 'Bac de semis avec couvercle transparent et aérations réglables.', '199.00', 15],
        ];

        DB::transaction(function () use ($catalog) {
            foreach ($catalog as [$slug, $categoryName, $image, $name, $description, $price, $stock]) {
                $category = Category::firstOrCreate(['slug' => $slug], ['name' => $categoryName]);

                Product::firstOrCreate(['slug' => "agrinova-demo-{$image}"], [
                    'category_id' => $category->id,
                    'name' => $name,
                    'description' => $description,
                    'price' => $price,
                    'stock' => $stock,
                    'image' => "/agriculture/{$image}.webp",
                    'is_active' => true,
                ]);
            }
        });
    }
}
