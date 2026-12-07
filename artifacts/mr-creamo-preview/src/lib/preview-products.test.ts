import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILT_IN_PREVIEW_CATEGORIES,
  clearLegacyPreviewProducts,
  getPreviewCategories,
  savePreviewCategories,
} from './preview-products.ts';

function withLocalStorage(run: (storage: Map<string, string>) => void) {
  const storage = new Map<string, string>();
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    } as unknown as Window,
  });

  try {
    run(storage);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
}

test('clears only obsolete local preview products', () => {
  withLocalStorage((storage) => {
    storage.set('mr-creamo-preview-products', '[{"id":"vanilla"}]');
    storage.set('mr-creamo-preview-last-order', '{"shopName":"متجر"}');

    clearLegacyPreviewProducts();

    assert.equal(storage.has('mr-creamo-preview-products'), false);
    assert.equal(storage.get('mr-creamo-preview-last-order'), '{"shopName":"متجر"}');
  });
});

test('persists custom categories', () => {
  withLocalStorage(() => {
    const category = { id: 'custom-desserts', name: 'حلويات', sortOrder: 3, isBuiltIn: false };
    savePreviewCategories([...BUILT_IN_PREVIEW_CATEGORIES, category]);
    assert.deepEqual(getPreviewCategories().map((item) => item.id), [
      'premium',
      'top',
      'extra',
      'custom-desserts',
    ]);
  });
});

test('restores immutable built-in labels and ignores duplicate custom names', () => {
  withLocalStorage((storage) => {
    storage.set('mr-creamo-preview-categories', JSON.stringify([
      { id: 'premium', name: 'Changed', sortOrder: 99 },
      { id: 'custom-one', name: 'قائمة', sortOrder: 3 },
      { id: 'custom-two', name: 'قائمة', sortOrder: 4 },
    ]));

    const categories = getPreviewCategories();
    assert.deepEqual(categories.map(({ id, name }) => [id, name]), [
      ['premium', 'الممتاز'],
      ['top', 'توب'],
      ['extra', 'إكسترا'],
      ['custom-one', 'قائمة'],
    ]);
  });
});
