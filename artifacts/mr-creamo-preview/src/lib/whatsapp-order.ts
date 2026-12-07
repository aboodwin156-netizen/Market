function digitsOnly(value: string) {
  return value.replace(/\D/g, '');
}

export function normalizeWhatsAppPhone(phone: string, countryCode: string) {
  const trimmedPhone = phone.trim();
  const trimmedCountryCode = countryCode.trim();

  if (!trimmedPhone) {
    throw new Error('A WhatsApp phone number is required.');
  }
  if (!/^\+?\d{1,3}$/.test(trimmedCountryCode)) {
    throw new Error('The country code must contain one to three digits.');
  }
  if (!/^\+?[\d\s().-]+$/.test(trimmedPhone)) {
    throw new Error('The WhatsApp number contains unsupported characters.');
  }

  const normalizedCountryCode = digitsOnly(trimmedCountryCode);
  let normalizedPhone = digitsOnly(trimmedPhone);
  if (trimmedPhone.startsWith('00')) {
    normalizedPhone = normalizedPhone.slice(2);
  } else if (!trimmedPhone.startsWith('+') && normalizedPhone.startsWith('0')) {
    normalizedPhone = `${normalizedCountryCode}${normalizedPhone.slice(1)}`;
  }

  if (!/^\d{8,15}$/.test(normalizedPhone)) {
    throw new Error('The WhatsApp number must contain 8 to 15 international digits.');
  }

  return normalizedPhone;
}

export function buildWhatsAppInquiryUrl(phone: string, countryCode: string, shopName = '') {
  const normalizedPhone = normalizeWhatsAppPhone(phone, countryCode);
  const url = new URL(`https://wa.me/${normalizedPhone}`);
  const message = 'مرحباً، لدي استفسار أو أود تعديل طلبية.';
  const normalizedShopName = shopName.trim();
  url.searchParams.set(
    'text',
    normalizedShopName ? `${message}\nاسم المحل: ${normalizedShopName}` : message,
  );
  return url.toString();
}
