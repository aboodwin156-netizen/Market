import type { ProductCategory, ProductUnitType } from "@workspace/db";

export interface TelegramOrderMessageItem {
  name: string;
  quantity: number;
  unitPrice: number;
  category: ProductCategory;
  categoryName: string;
  categorySortOrder: number;
  unitType?: ProductUnitType;
  weight?: string;
  packDescription?: string | null;
}

export interface TelegramOrderMessageInput {
  shopName: string;
  items: readonly TelegramOrderMessageItem[];
}

interface CustomerField {
  label: string;
  value: string;
}

function cleanText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

function escapeTelegramHtml(value: string): string {
  return cleanText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getCustomerFields(order: TelegramOrderMessageInput): CustomerField[] {
  return [{ label: "اسم المحل", value: order.shopName }];
}

function formatItemUnitDetails(item: TelegramOrderMessageItem): string {
  const weight = item.weight ? cleanText(item.weight) : "";
  const packDescription = item.packDescription
    ? cleanText(item.packDescription)
    : "";
  if (item.unitType !== "bags") {
    return ["عبوة", weight].filter(Boolean).join(" · ");
  }
  if (!packDescription) {
    return ["كيس", weight].filter(Boolean).join(" · ");
  }
  const bundle = packDescription.startsWith("شنتاية")
    ? packDescription
    : `شنتاية ${packDescription}`;
  return [
    bundle,
    weight && !bundle.includes(weight) ? weight : undefined,
  ].filter((value): value is string => Boolean(value)).join(" · ");
}

export function formatTelegramOrder(
  order: TelegramOrderMessageInput,
  dividerLines = false,
): string {
  const formatPrice = (value: number) => new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(value);
  const header = getCustomerFields(order).map(
    ({ label, value }) => `${label}: ${escapeTelegramHtml(value)}`,
  );
  const groupedItems = new Map<
    string,
    { name: string; sortOrder: number; items: TelegramOrderMessageItem[] }
  >();
  for (const item of order.items) {
    const section = groupedItems.get(item.category);
    if (section) {
      section.items.push(item);
    } else {
      groupedItems.set(item.category, {
        name: item.categoryName,
        sortOrder: item.categorySortOrder,
        items: [item],
      });
    }
  }
  const categorySections = [...groupedItems.values()]
    .sort((left, right) =>
      left.sortOrder - right.sortOrder || left.name.localeCompare(right.name),
    )
    .map(({ name, items }) => [
      escapeTelegramHtml(name),
      ...items.flatMap((item, index) => [
        `${index + 1}. ${escapeTelegramHtml(item.name)} (${escapeTelegramHtml(formatItemUnitDetails(item))})`,
        `الكمية: ${formatPrice(item.quantity)} | سعر الوحدة: ${formatPrice(item.unitPrice)} ل.س | الإجمالي: ${formatPrice(item.quantity * item.unitPrice)} ل.س`,
      ]),
    ].join("\n"));
  const totalItems = order.items.reduce((total, item) => total + item.quantity, 0);
  const totalPrice = order.items.reduce(
    (total, item) => total + item.quantity * item.unitPrice,
    0,
  );
  const summary = [
    `إجمالي الوحدات: ${formatPrice(totalItems)}`,
    `الإجمالي الكلي: ${formatPrice(totalPrice)} ل.س`,
  ];

  return [header.join("\n"), ...categorySections, summary.join("\n")]
    .join(dividerLines ? "\n──────────\n" : "\n\n");
}
