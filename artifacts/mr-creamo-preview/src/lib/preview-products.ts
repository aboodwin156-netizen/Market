export interface ProductCategoryOption {
  id: string;
  name: string;
  sortOrder: number;
  isBuiltIn: boolean;
}

export const BUILT_IN_PREVIEW_CATEGORIES: ProductCategoryOption[] = [
  { id: 'premium', name: 'الممتاز', sortOrder: 0, isBuiltIn: true },
  { id: 'top', name: 'توب', sortOrder: 1, isBuiltIn: true },
  { id: 'extra', name: 'إكسترا', sortOrder: 2, isBuiltIn: true },
];

const LEGACY_PRODUCTS_STORAGE_KEY = 'mr-creamo-preview-products';
const CATEGORY_STORAGE_KEY = 'mr-creamo-preview-categories';

export function clearLegacyPreviewProducts(): void {
  window.localStorage.removeItem(LEGACY_PRODUCTS_STORAGE_KEY);
}

export function getPreviewCategories(): ProductCategoryOption[] {
  try {
    const stored = window.localStorage.getItem(CATEGORY_STORAGE_KEY);
    if (!stored) return [...BUILT_IN_PREVIEW_CATEGORIES];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [...BUILT_IN_PREVIEW_CATEGORIES];

    const ids = new Set(BUILT_IN_PREVIEW_CATEGORIES.map((category) => category.id));
    const names = new Set(BUILT_IN_PREVIEW_CATEGORIES.map((category) => category.name.toLocaleLowerCase()));
    const customCategories: ProductCategoryOption[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== 'object'
        || !('id' in value) || typeof value.id !== 'string'
        || !('name' in value) || typeof value.name !== 'string'
        || !('sortOrder' in value) || typeof value.sortOrder !== 'number'
        || !Number.isInteger(value.sortOrder)
        || ids.has(value.id)) continue;
      const name = value.name.trim();
      const normalizedName = name.toLocaleLowerCase();
      if (!name || name.length > 80 || names.has(normalizedName)) continue;
      ids.add(value.id);
      names.add(normalizedName);
      customCategories.push({
        id: value.id,
        name,
        sortOrder: Math.max(3, value.sortOrder),
        isBuiltIn: false,
      });
    }
    return [...BUILT_IN_PREVIEW_CATEGORIES, ...customCategories]
      .sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
  } catch {
    return [...BUILT_IN_PREVIEW_CATEGORIES];
  }
}

export function savePreviewCategories(categories: ProductCategoryOption[]): void {
  const builtInIds = new Set(BUILT_IN_PREVIEW_CATEGORIES.map((category) => category.id));
  const customCategories = categories
    .filter((category) => !builtInIds.has(category.id))
    .map((category) => ({ ...category, isBuiltIn: false }));
  window.localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(customCategories));
}

