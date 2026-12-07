import assert from 'node:assert/strict';
import test from 'node:test';
import { formatProductUnitDetails, getProductUnitPriceLabel } from './product-units.ts';

test('formats container and bag details without assuming legacy weights', () => {
  assert.equal(formatProductUnitDetails('package', '300 غرام'), 'عبوة · 300 غرام');
  assert.equal(formatProductUnitDetails('package'), 'عبوة');
  assert.equal(
    formatProductUnitDetails('bags', '2 كيلو', 'شنتاية 5 أكياس (10 كيلو)'),
    'شنتاية 5 أكياس (10 كيلو) · 2 كيلو',
  );
  assert.equal(formatProductUnitDetails('bags', '400 غرام'), 'كيس · 400 غرام');
  assert.equal(getProductUnitPriceLabel('bags'), 'كيس');
});
