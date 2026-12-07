export type ProductUnitType = 'package' | 'bags';

export function getProductUnitLabel(unitType: ProductUnitType | undefined): string {
  return unitType === 'bags' ? 'كيس' : 'عبوة';
}

export function getProductUnitPriceLabel(
  unitType: ProductUnitType | undefined,
  packDescription?: string | null,
): string {
  if (unitType !== 'bags') return 'عبوة';
  return packDescription?.trim() ? 'شنتاية' : 'كيس';
}

export function formatProductUnitDetails(
  unitType: ProductUnitType | undefined,
  weight?: string | null,
  packDescription?: string | null,
): string {
  const cleanWeight = weight?.trim() ?? '';
  const cleanPack = packDescription?.trim() ?? '';
  if (unitType !== 'bags') {
    return [getProductUnitLabel(unitType), cleanWeight].filter(Boolean).join(' · ');
  }
  if (!cleanPack) {
    return [getProductUnitLabel(unitType), cleanWeight].filter(Boolean).join(' · ');
  }
  const bundle = cleanPack.startsWith('شنتاية') ? cleanPack : `شنتاية ${cleanPack}`;
  return [
    bundle,
    cleanWeight && !bundle.includes(cleanWeight) ? cleanWeight : undefined,
  ].filter((value): value is string => Boolean(value)).join(' · ');
}
