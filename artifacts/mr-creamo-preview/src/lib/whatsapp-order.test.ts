import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWhatsAppInquiryUrl,
  normalizeWhatsAppPhone,
} from './whatsapp-order.ts';

test('formats the provided Syrian local number for WhatsApp', () => {
  assert.equal(normalizeWhatsAppPhone('0991324510', '963'), '963991324510');
});

test('accepts international phone formats with plus or 00 prefixes', () => {
  assert.equal(normalizeWhatsAppPhone('+963 99 132 4510', '963'), '963991324510');
  assert.equal(normalizeWhatsAppPhone('00963 99 132 4510', '963'), '963991324510');
  assert.equal(normalizeWhatsAppPhone('963991324510', '963'), '963991324510');
});

test('rejects missing, too-short, too-long, or invalid phone configuration', () => {
  assert.throws(() => normalizeWhatsAppPhone('', '963'), /required/);
  assert.throws(() => normalizeWhatsAppPhone('12345', '963'), /8 to 15/);
  assert.throws(() => normalizeWhatsAppPhone('1234567890123456', '963'), /8 to 15/);
  assert.throws(() => normalizeWhatsAppPhone('0991324510', '9+63'), /country code/);
  assert.throws(() => normalizeWhatsAppPhone('Call 0991324510', '963'), /unsupported characters/);
});

test('builds a tap-to-chat link for WhatsApp inquiries', () => {
  const url = new URL(buildWhatsAppInquiryUrl('0991324510', '963', 'متجر الشام'));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/963991324510');
  assert.equal(url.searchParams.get('text'), 'مرحباً، لدي استفسار أو أود تعديل طلبية.\nاسم المحل: متجر الشام');
  assert.doesNotMatch(url.searchParams.get('text') ?? '', /هاتف|موقع|تسجيل الدخول|login|phone|location/i);
});

test('keeps the existing message when no shop name is available', () => {
  const url = new URL(buildWhatsAppInquiryUrl('0991324510', '963'));
  assert.equal(url.searchParams.get('text'), 'مرحباً، لدي استفسار أو أود تعديل طلبية.');
});
