import { Droplets, Leaf, Shovel, Sprout, Tractor, Warehouse } from 'lucide-react'

export const agriculture = {
  'semences-et-plants': { icon: Sprout, image: 'semences', description: 'Du semis aux premières pousses' },
  'engrais-et-fertilisants': { icon: Leaf, image: 'engrais', description: 'Pour nourrir les sols et les cultures' },
  irrigation: { icon: Droplets, image: 'irrigation', description: 'L’eau, au plus près des racines' },
  'outillage-agricole': { icon: Shovel, image: 'outillage', description: 'Les bons gestes, les bons outils' },
  'materiel-et-equipements': { icon: Tractor, image: 'materiel', description: 'Équipez votre exploitation' },
  'serres-et-accessoires': { icon: Warehouse, image: 'serres', description: 'Protégez vos jeunes cultures' },
}
