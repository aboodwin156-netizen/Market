import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAdminCategoriesQueryKey,
  getListAdminOrdersQueryKey,
  getListAdminProductsQueryKey,
  getListProductCategoriesQueryKey,
  getListProductsQueryKey,
  OrderStatus,
  useCreateProductCategory,
  useCreateProduct,
  useDeleteProduct,
  useDeleteProductCategory,
  useGetAdminStatus,
  useListAdminCategories,
  useListAdminOrders,
  useListAdminProducts,
  useUpdateProductCategory,
  useUpdateOrderStatus,
  useUpdateProduct,
  type AdminOrder,
  type Product,
  type ProductCategoryItem,
  type ProductCategoryUpdateInput,
  type ProductInput,
} from '@workspace/api-client-react';
import { ImagePlus, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { Link } from 'wouter';
import { formatProductUnitDetails, getProductUnitPriceLabel, type ProductUnitType } from '@/lib/product-units';

const STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'جديد',
  confirmed: 'مؤكد',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};
const STATUS_ORDER: OrderStatus[] = ['new', 'confirmed', 'delivered', 'cancelled'];

const number = new Intl.NumberFormat('ar-SY');
const dateTime = new Intl.DateTimeFormat('ar-SY', {
  timeZone: 'Asia/Damascus',
  dateStyle: 'medium',
  timeStyle: 'short',
});

type Tab = 'orders' | 'products';

function ProductCategoryManager({ categories, usedCategoryIds, busy = false, onCreate, onUpdate, onDelete, onReorder }: {
  categories: readonly ProductCategoryItem[];
  usedCategoryIds: ReadonlySet<string>;
  busy?: boolean;
  onCreate: (name: string) => Promise<void>;
  onUpdate: (categoryId: string, data: ProductCategoryUpdateInput) => Promise<void>;
  onDelete: (categoryId: string) => Promise<void>;
  onReorder: (categoryIds: string[]) => Promise<void>;
}) {
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const orderedCategories = [...categories].sort((left, right) =>
    left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
  );
  const customCategories = orderedCategories.filter((category) => !category.isBuiltIn);
  const disabled = busy || working;

  const run = async (action: () => Promise<void>, fallback: string) => {
    setError('');
    setWorking(true);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : fallback);
    } finally {
      setWorking(false);
    }
  };

  const submitNew = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await run(async () => {
      await onCreate(newName);
      setNewName('');
    }, 'تعذر إنشاء التصنيف.');
  };

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    await run(async () => {
      await onUpdate(editing.id, { name: editing.name });
      setEditing(null);
    }, 'تعذر تعديل التصنيف.');
  };

  const moveCategory = (categoryId: string, direction: -1 | 1) => {
    const index = customCategories.findIndex((category) => category.id === categoryId);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= customCategories.length) return;
    const reordered = [...customCategories];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    void run(() => onReorder(reordered.map((category) => category.id)), 'تعذر تغيير ترتيب التصنيفات.');
  };

  return <section className="admin-category-manager" aria-labelledby="admin-category-title">
    <div className="admin-toolbar">
      <h3 id="admin-category-title">تصنيفات المنتجات</h3>
      <span>التصنيفات الأساسية ثابتة، ويمكنك إدارة التصنيفات المخصصة.</span>
    </div>
    <form className="admin-category-create" onSubmit={(event) => void submitNew(event)}>
      <input
        type="text"
        maxLength={80}
        value={newName}
        onChange={(event) => setNewName(event.target.value)}
        placeholder="اسم التصنيف الجديد"
        aria-label="اسم التصنيف الجديد"
        data-testid="input-new-category"
      />
      <button type="submit" className="admin-btn" disabled={disabled || !newName.trim()} data-testid="button-add-category">
        <Plus size={15} /> إضافة تصنيف
      </button>
    </form>
    <ul className="admin-category-list">
      {orderedCategories.map((category) => {
        const index = customCategories.findIndex((item) => item.id === category.id);
        const isEditing = editing?.id === category.id;
        return <li className="admin-category-row" key={category.id} data-testid={`category-${category.id}`}>
          {isEditing && editing ? <form className="admin-category-edit" onSubmit={(event) => void submitEdit(event)}>
            <input
              type="text"
              maxLength={80}
              value={editing.name}
              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
              aria-label={`اسم التصنيف ${category.name}`}
              autoFocus
            />
            <button type="submit" className="admin-btn" disabled={disabled || !editing.name.trim()}>حفظ</button>
            <button type="button" className="admin-btn is-ghost" onClick={() => setEditing(null)}>إلغاء</button>
          </form> : <>
            <span className="admin-category-name">{category.name}</span>
            {category.isBuiltIn
              ? <span className="admin-category-protected">أساسي</span>
              : <div className="admin-category-actions">
                  <button type="button" className="admin-btn is-ghost" disabled={disabled} onClick={() => setEditing({ id: category.id, name: category.name })}>تعديل</button>
                  <button type="button" className="admin-btn is-ghost" disabled={disabled || index <= 0} onClick={() => moveCategory(category.id, -1)} aria-label={`رفع ${category.name}`}>↑</button>
                  <button type="button" className="admin-btn is-ghost" disabled={disabled || index === customCategories.length - 1} onClick={() => moveCategory(category.id, 1)} aria-label={`خفض ${category.name}`}>↓</button>
                  <button
                    type="button"
                    className="admin-btn is-danger"
                    disabled={disabled || usedCategoryIds.has(category.id)}
                    onClick={() => {
                      if (window.confirm(`حذف تصنيف «${category.name}»؟`)) {
                        void run(() => onDelete(category.id), 'تعذر حذف التصنيف.');
                      }
                    }}
                    title={usedCategoryIds.has(category.id) ? 'انقل المنتجات إلى تصنيف آخر أولاً' : undefined}
                  >حذف</button>
                </div>}
          </>}
        </li>;
      })}
    </ul>
    {error && <p className="admin-error" role="alert" data-testid="category-manager-error">{error}</p>}
  </section>;
}

/* -------------------------------- Orders -------------------------------- */

function OrdersPanel() {
  const queryClient = useQueryClient();
  const ordersQuery = useListAdminOrders({ query: { queryKey: getListAdminOrdersQueryKey(), refetchInterval: 30_000 } });
  const updateStatus = useUpdateOrderStatus();
  const [filter, setFilter] = useState<OrderStatus | 'all'>('all');
  const [error, setError] = useState('');
  const orders = ordersQuery.data ?? [];

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: orders.length };
    for (const order of orders) result[order.status] = (result[order.status] ?? 0) + 1;
    return result;
  }, [orders]);
  const visible = filter === 'all' ? orders : orders.filter((order) => order.status === filter);

  const changeStatus = async (order: AdminOrder, next: OrderStatus) => {
    setError('');
    try {
      await updateStatus.mutateAsync({ orderId: order.id, data: { status: next } });
      await queryClient.invalidateQueries({ queryKey: getListAdminOrdersQueryKey() });
    } catch {
      setError('تعذر تغيير حالة الطلب. حاول مجدداً.');
    }
  };

  return <section aria-labelledby="orders-title">
    <div className="admin-toolbar">
      <h2 id="orders-title">الطلبات</h2>
      <button type="button" className="admin-btn is-ghost" onClick={() => void ordersQuery.refetch()} data-testid="button-refresh-orders">
        <RefreshCw size={15} className={ordersQuery.isFetching ? 'is-spinning' : ''} /> تحديث
      </button>
    </div>
    <div className="admin-filters" role="group" aria-label="تصفية حسب الحالة">
      {(['all', ...STATUS_ORDER] as const).map((key) => (
        <button key={key} type="button" className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)} data-testid={`filter-${key}`}>
          {key === 'all' ? 'الكل' : STATUS_LABELS[key]} <span>{number.format(counts[key] ?? 0)}</span>
        </button>
      ))}
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {ordersQuery.isLoading && <p className="admin-note">جارٍ تحميل الطلبات...</p>}
    {ordersQuery.isError && <p className="admin-error" role="alert">تعذر تحميل الطلبات.</p>}
    {ordersQuery.isSuccess && visible.length === 0 && <p className="admin-note" data-testid="orders-empty">لا توجد طلبات{filter === 'all' ? ' بعد' : ' بهذه الحالة'}.</p>}
    <div className="admin-table-wrap">
      {visible.length > 0 && <table className="admin-table" data-testid="orders-table">
        <thead><tr><th>وقت الطلب</th><th>اسم المحل</th><th>الأصناف</th><th>الإجمالي</th><th>الحالة</th></tr></thead>
        <tbody>
          {visible.map((order) => <tr key={order.id} data-testid={`row-order-${order.id}`}>
            <td className="nowrap">{dateTime.format(new Date(order.submittedAt))}</td>
            <td><strong>{order.shopName}</strong></td>
            <td>
              <ul className="admin-items">
                {order.items.map((item) => <li key={item.productId}>
                  {item.name} × {number.format(item.quantity)}
                  <small>({number.format(item.unitPrice)} ل.س / {getProductUnitPriceLabel(item.unitType, item.packDescription)})</small>
                  {item.categoryName && <small className="admin-order-category">{item.categoryName}</small>}
                  <small className="admin-order-unit">{formatProductUnitDetails(item.unitType, item.weight, item.packDescription)}</small>
                </li>)}
              </ul>
            </td>
            <td className="nowrap"><strong>{number.format(order.totalPrice)} ل.س</strong><small>{number.format(order.totalItems)} وحدة</small></td>
            <td>
              <select
                className={`status-select status-${order.status}`} value={order.status} aria-label={`حالة طلب ${order.shopName}`}
                disabled={updateStatus.isPending} onChange={(event) => void changeStatus(order, event.target.value as OrderStatus)}
                data-testid={`select-status-${order.id}`}
              >
                {STATUS_ORDER.map((key) => <option key={key} value={key}>{STATUS_LABELS[key]}</option>)}
              </select>
            </td>
          </tr>)}
        </tbody>
      </table>}
    </div>
  </section>;
}

/* ------------------------------- Products ------------------------------- */

const MAX_IMAGE_SIDE = 900;

/** Shrinks a chosen photo in the browser so uploads stay small and fast. */
function resizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('not-image')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('no-canvas')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad-image')); };
    img.src = url;
  });
}

interface ProductDraft {
  name: string;
  description: string;
  ingredients: string;
  category: Product['category'];
  unitType: ProductUnitType;
  weight: string;
  packDescription: string | null;
  price: string;
  sortOrder: string;
  isActive: boolean;
  /** undefined = keep current image, null = remove, string = new image (data URL) */
  imageData: string | null | undefined;
}

function emptyDraft(nextSort: number): ProductDraft {
  return {
    name: '',
    description: '',
    ingredients: '',
    category: 'extra',
    unitType: 'package',
    weight: '',
    packDescription: null,
    price: '',
    sortOrder: String(nextSort),
    isActive: true,
    imageData: undefined,
  };
}
function draftFromProduct(product: Product): ProductDraft {
  return {
    name: product.name,
    description: product.description,
    ingredients: product.ingredients,
    category: product.category,
    unitType: product.unitType,
    weight: product.weight,
    packDescription: product.packDescription,
    price: String(product.price),
    sortOrder: String(product.sortOrder),
    isActive: product.isActive,
    imageData: undefined,
  };
}

function ProductsPanel() {
  const queryClient = useQueryClient();
  const productsQuery = useListAdminProducts({ query: { queryKey: getListAdminProductsQueryKey() } });
  const categoriesQuery = useListAdminCategories({ query: { queryKey: getListAdminCategoriesQueryKey() } });
  const [editing, setEditing] = useState<{ product: Product | null } | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const deleteProduct = useDeleteProduct();
  const createCategory = useCreateProductCategory();
  const updateCategory = useUpdateProductCategory();
  const deleteCategory = useDeleteProductCategory();
  const [error, setError] = useState('');
  const products = productsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const categoryLabels = new Map(categories.map((category) => [category.id, category.name]));
  const usedCategoryIds = new Set(products.map((product) => product.category));

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListAdminCategoriesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListProductCategoriesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListAdminProductsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() }),
    ]);
  };

  const createCategoryAndRefresh = async (name: string) => {
    await createCategory.mutateAsync({ data: { name } });
    await refresh();
  };
  const updateCategoryAndRefresh = async (categoryId: string, data: ProductCategoryUpdateInput) => {
    await updateCategory.mutateAsync({ categoryId, data });
    await refresh();
  };
  const deleteCategoryAndRefresh = async (categoryId: string) => {
    await deleteCategory.mutateAsync({ categoryId });
    await refresh();
  };
  const reorderCategoriesAndRefresh = async (ids: string[]) => {
    for (const [index, categoryId] of ids.entries()) {
      await updateCategory.mutateAsync({ categoryId, data: { sortOrder: index + 3 } });
    }
    await refresh();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setError('');
    try {
      await deleteProduct.mutateAsync({ productId: deleting.id });
      setDeleting(null);
      await refresh();
    } catch {
      setError('تعذر حذف المنتج. حاول مجدداً.');
      setDeleting(null);
    }
  };

  return <section aria-labelledby="products-title">
    <div className="admin-toolbar">
      <h2 id="products-title">المنتجات</h2>
      <button type="button" className="admin-btn" onClick={() => setEditing({ product: null })} data-testid="button-add-product">
        <Plus size={16} /> إضافة منتج
      </button>
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {productsQuery.isLoading && <p className="admin-note">جارٍ تحميل المنتجات...</p>}
    {productsQuery.isError && <p className="admin-error" role="alert">تعذر تحميل المنتجات.</p>}
    {categoriesQuery.isLoading && <p className="admin-note">جارٍ تحميل التصنيفات...</p>}
    {categoriesQuery.isError && <p className="admin-error" role="alert">تعذر تحميل التصنيفات.</p>}
    {categoriesQuery.isSuccess && <ProductCategoryManager
      categories={categories}
      usedCategoryIds={usedCategoryIds}
      busy={createCategory.isPending || updateCategory.isPending || deleteCategory.isPending}
      onCreate={createCategoryAndRefresh}
      onUpdate={updateCategoryAndRefresh}
      onDelete={deleteCategoryAndRefresh}
      onReorder={reorderCategoriesAndRefresh}
    />}
    {productsQuery.isSuccess && products.length === 0 && <p className="admin-note" data-testid="products-empty">لا توجد منتجات. أضف أول منتج.</p>}
    <div className="admin-products">
      {products.map((product) => <article className={`admin-product${product.isActive ? '' : ' is-hidden'}`} key={product.id} data-testid={`card-product-${product.id}`}>
        <div className="admin-product-img">
          {product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <span>بدون صورة</span>}
        </div>
        <div className="admin-product-body">
          <div className="admin-product-title">
            <strong>{product.name}</strong>
            <span className="admin-product-category">{categoryLabels.get(product.category) ?? product.category}</span>
            {!product.isActive && <em>مخفي عن الزبائن</em>}
          </div>
          {product.description && <p>{product.description}</p>}
          {product.ingredients && <p className="muted"><b>المكونات:</b> {product.ingredients}</p>}
          <p className="muted admin-unit-details">{formatProductUnitDetails(product.unitType, product.weight, product.packDescription)}</p>
          <div className="admin-product-price">{number.format(product.price)} ل.س / {getProductUnitPriceLabel(product.unitType, product.packDescription)}</div>
        </div>
        <div className="admin-product-actions">
          <button type="button" className="admin-btn is-ghost" onClick={() => setEditing({ product })} data-testid={`button-edit-${product.id}`}><Pencil size={14} /> تعديل</button>
          <button type="button" className="admin-btn is-danger" onClick={() => setDeleting(product)} data-testid={`button-delete-${product.id}`}><Trash2 size={14} /> حذف</button>
        </div>
      </article>)}
    </div>

    {editing && <ProductDialog
      product={editing.product}
      categories={categories}
      nextSort={(products.reduce((max, product) => Math.max(max, product.sortOrder), 0)) + 1}
      onClose={() => setEditing(null)}
      onSaved={async () => { setEditing(null); await refresh(); }}
    />}

    {deleting && <div className="admin-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleting(null); }}>
      <section className="admin-dialog is-small" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" dir="rtl">
        <h3 id="delete-title">حذف «{deleting.name}»؟</h3>
        <p>سيختفي المنتج من المتجر نهائياً. الطلبات القديمة تبقى محفوظة كما هي. إن أردت إخفاءه فقط، عدّله وأوقف خيار «ظاهر للزبائن».</p>
        <div className="admin-dialog-actions">
          <button type="button" className="admin-btn is-ghost" onClick={() => setDeleting(null)}>إلغاء</button>
          <button type="button" className="admin-btn is-danger" disabled={deleteProduct.isPending} onClick={() => void confirmDelete()} data-testid="button-confirm-delete">
            {deleteProduct.isPending ? 'جارٍ الحذف...' : 'حذف المنتج'}
          </button>
        </div>
      </section>
    </div>}
  </section>;
}

function ProductDialog({ product, categories, nextSort, onClose, onSaved }: {
  product: Product | null;
  categories: readonly ProductCategoryItem[];
  nextSort: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const [draft, setDraft] = useState<ProductDraft>(() => (product ? draftFromProduct(product) : emptyDraft(nextSort)));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));

  const previewSrc = draft.imageData === undefined ? product?.imageUrl ?? null : draft.imageData;

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const dataUrl = await resizeImage(file);
      if (dataUrl.length > 2_400_000) { setError('الصورة كبيرة جداً، اختر صورة أصغر.'); return; }
      set('imageData', dataUrl);
    } catch {
      setError('تعذر قراءة الصورة. اختر ملف صورة صالحاً.');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    setError('');
    const name = draft.name.trim();
    const price = Number(draft.price);
    const sortOrder = Number(draft.sortOrder || 0);
    if (!name) { setError('اسم المنتج مطلوب.'); return; }
    if (draft.price.trim() === '' || !Number.isInteger(price) || price < 0) { setError('السعر يجب أن يكون رقماً صحيحاً (بدون كسور).'); return; }
    if (!Number.isInteger(sortOrder) || sortOrder < 0) { setError('الترتيب يجب أن يكون رقماً صحيحاً.'); return; }
    if (!categories.some((category) => category.id === draft.category)) { setError('اختر تصنيفاً صالحاً للمنتج.'); return; }
    const data: ProductInput = {
      name,
      description: draft.description.trim(),
      ingredients: draft.ingredients.trim(),
      category: draft.category,
      unitType: draft.unitType,
      weight: draft.weight.trim(),
      packDescription: draft.unitType === 'bags' ? draft.packDescription?.trim() || null : null,
      price,
      sortOrder,
      isActive: draft.isActive,
      ...(draft.imageData !== undefined ? { imageData: draft.imageData } : {}),
    };
    setSaving(true);
    try {
      if (product) await updateProduct.mutateAsync({ productId: product.id, data });
      else await createProduct.mutateAsync({ data });
      await onSaved();
    } catch {
      setError('تعذر حفظ المنتج. تحقق من البيانات وحاول مجدداً.');
      setSaving(false);
    }
  };

  return <div className="admin-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="product-dialog-title" dir="rtl" data-testid="dialog-product">
      <div className="admin-dialog-head">
        <h3 id="product-dialog-title">{product ? 'تعديل المنتج' : 'إضافة منتج'}</h3>
        <button type="button" className="admin-icon-btn" onClick={onClose} aria-label="إغلاق"><X size={18} /></button>
      </div>

      <div className="admin-image-field">
        <div className="admin-image-preview">
          {previewSrc ? <img src={previewSrc} alt="معاينة صورة المنتج" /> : <span>لا توجد صورة</span>}
        </div>
        <div className="admin-image-buttons">
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => void pickImage(event.target.files?.[0])} data-testid="input-product-image" />
          <button type="button" className="admin-btn is-ghost" onClick={() => fileRef.current?.click()}><ImagePlus size={15} /> {previewSrc ? 'تغيير الصورة' : 'رفع صورة'}</button>
          {previewSrc && <button type="button" className="admin-btn is-ghost" onClick={() => set('imageData', null)}>إزالة الصورة</button>}
        </div>
      </div>

      <label className="admin-field"><span>اسم المنتج *</span>
        <input type="text" maxLength={100} value={draft.name} onChange={(event) => set('name', event.target.value)} data-testid="input-product-name" />
      </label>
      <label className="admin-field"><span>الوصف</span>
        <textarea rows={3} maxLength={1000} value={draft.description} onChange={(event) => set('description', event.target.value)} data-testid="input-product-description" />
      </label>
      <label className="admin-field"><span>المكونات</span>
        <textarea rows={3} maxLength={1000} value={draft.ingredients} onChange={(event) => set('ingredients', event.target.value)} data-testid="input-product-ingredients" />
      </label>
      <label className="admin-field"><span>التصنيف</span>
        <select value={draft.category} onChange={(event) => set('category', event.target.value)} data-testid="input-product-category">
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </label>
      <ProductUnitFields
        unitType={draft.unitType}
        weight={draft.weight}
        packDescription={draft.packDescription}
        testIdPrefix="product"
        onUnitTypeChange={(value) => set('unitType', value)}
        onWeightChange={(value) => set('weight', value)}
        onPackDescriptionChange={(value) => set('packDescription', value)}
      />
      <div className="admin-field-row">
        <label className="admin-field"><span>السعر (ل.س) *</span>
          <input type="number" inputMode="numeric" min={0} step={1} value={draft.price} onChange={(event) => set('price', event.target.value)} data-testid="input-product-price" />
        </label>
        <label className="admin-field"><span>ترتيب الظهور</span>
          <input type="number" inputMode="numeric" min={0} step={1} value={draft.sortOrder} onChange={(event) => set('sortOrder', event.target.value)} data-testid="input-product-sort" />
        </label>
      </div>
      <label className="admin-check">
        <input type="checkbox" checked={draft.isActive} onChange={(event) => set('isActive', event.target.checked)} data-testid="input-product-active" />
        <span>ظاهر للزبائن في المتجر</span>
      </label>

      {error && <p className="admin-error" role="alert" data-testid="product-form-error">{error}</p>}
      <div className="admin-dialog-actions">
        <button type="button" className="admin-btn is-ghost" onClick={onClose}>إلغاء</button>
        <button type="button" className="admin-btn" disabled={saving} onClick={() => void save()} data-testid="button-save-product">{saving ? 'جارٍ الحفظ...' : 'حفظ'}</button>
      </div>
    </section>
  </div>;
}

function ProductUnitFields({
  unitType,
  weight,
  packDescription,
  testIdPrefix,
  onUnitTypeChange,
  onWeightChange,
  onPackDescriptionChange,
}: {
  unitType: ProductUnitType;
  weight: string;
  packDescription: string | null;
  testIdPrefix: string;
  onUnitTypeChange: (value: ProductUnitType) => void;
  onWeightChange: (value: string) => void;
  onPackDescriptionChange: (value: string | null) => void;
}) {
  const weightPresets = unitType === 'package'
    ? ['300 غرام', '500 غرام']
    : ['400 غرام', '500 غرام', '2 كيلو'];
  const packPresets = ['شنتاية 25 كيس', 'شنتاية 5 أكياس (10 كيلو)'];

  return <section className="admin-unit-fields" aria-label="تفاصيل الوحدة">
    <label className="admin-field"><span>نوع الوحدة</span>
      <select value={unitType} onChange={(event) => onUnitTypeChange(event.target.value === 'bags' ? 'bags' : 'package')} data-testid={`input-${testIdPrefix}-unit-type`}>
        <option value="package">عبوة</option>
        <option value="bags">أكياس</option>
      </select>
    </label>
    <div className="admin-field">
      <span>الوزن / الحجم</span>
      <div className="admin-unit-presets" role="group" aria-label="أوزان جاهزة">
        {weightPresets.map((preset) => <button
          key={preset}
          type="button"
          className={`admin-unit-preset${weight === preset ? ' is-active' : ''}`}
          aria-pressed={weight === preset}
          onClick={() => onWeightChange(preset)}
          data-testid={`button-${testIdPrefix}-weight-${preset.replace(/\s+/g, '-')}`}
        >{preset}</button>)}
      </div>
      <input type="text" maxLength={80} value={weight} onChange={(event) => onWeightChange(event.target.value)} placeholder="أو أدخل وزناً مخصصاً" data-testid={`input-${testIdPrefix}-weight`} />
    </div>
    {unitType === 'bags' && <div className="admin-field">
      <span>الشنتاية (اختياري)</span>
      <div className="admin-unit-presets" role="group" aria-label="خيارات الشنتاية">
        {packPresets.map((preset) => <button
          key={preset}
          type="button"
          className={`admin-unit-preset${packDescription === preset ? ' is-active' : ''}`}
          aria-pressed={packDescription === preset}
          onClick={() => onPackDescriptionChange(packDescription === preset ? null : preset)}
          data-testid={`button-${testIdPrefix}-pack-${preset.startsWith('شنتاية 25') ? '25-bags' : '5-bags-10kg'}`}
        >{preset}</button>)}
      </div>
      <input
        type="text"
        maxLength={120}
        value={packDescription ?? ''}
        onChange={(event) => onPackDescriptionChange(event.target.value || null)}
        placeholder="أو أدخل وصف شنتاية مخصصاً"
        data-testid={`input-${testIdPrefix}-pack-description`}
      />
    </div>}
  </section>;
}

export default function AdminPage() {
  const status = useGetAdminStatus({ query: { retry: false } });
  const [tab, setTab] = useState<Tab>('orders');
  const [authError, setAuthError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  if (status.isLoading) {
    return <div className="auth-loading" aria-label="جارٍ التحقق من صلاحيات الإدارة"><span /></div>;
  }
  if (!status.data?.isAdmin) {
    return <AdminLogin
      initialError={status.isError ? 'تعذر الاتصال بخدمة تسجيل الدخول.' : ''}
      onAuthenticated={async () => {
        const result = await status.refetch();
        if (!result.data?.isAdmin) throw new Error('تعذر التحقق من جلسة الإدارة.');
      }}
    />;
  }

  const logout = async () => {
    setAuthError('');
    setLoggingOut(true);
    try {
      const response = await fetch('/api/admin/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('تعذر إنهاء جلسة الإدارة.');
      await status.refetch();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'تعذر إنهاء جلسة الإدارة.');
    } finally {
      setLoggingOut(false);
    }
  };

  return <main className="admin-page" dir="rtl" lang="ar">
    <header className="admin-header">
      <div>
        <h1>لوحة إدارة مستر كريمو</h1>
        <p>متابعة الطلبات وإدارة المنتجات</p>
      </div>
      <div className="admin-dialog-actions">
        <Link href="/shop" className="admin-btn is-ghost" data-testid="link-back-store">العودة إلى المتجر</Link>
        <button type="button" className="admin-btn is-ghost" onClick={() => void logout()} disabled={loggingOut} data-testid="button-admin-logout">
          {loggingOut ? 'جارٍ تسجيل الخروج...' : 'تسجيل الخروج'}
        </button>
      </div>
    </header>
    {authError && <p className="admin-error" role="alert">{authError}</p>}
    <nav className="admin-tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'orders'} className={tab === 'orders' ? 'is-active' : ''} onClick={() => setTab('orders')} data-testid="tab-orders">الطلبات</button>
      <button role="tab" aria-selected={tab === 'products'} className={tab === 'products' ? 'is-active' : ''} onClick={() => setTab('products')} data-testid="tab-products">المنتجات</button>
    </nav>
    {tab === 'orders' ? <OrdersPanel /> : <ProductsPanel />}
  </main>;
}

function AdminLogin({ initialError, onAuthenticated }: {
  initialError: string;
  onAuthenticated: () => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [working, setWorking] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setWorking(true);
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ pin, password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setError(result.error ?? 'تعذر تسجيل الدخول.');
        return;
      }
      setPin('');
      setPassword('');
      await onAuthenticated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تعذر الاتصال بخدمة تسجيل الدخول.');
    } finally {
      setWorking(false);
    }
  };

  return <main className="admin-page" dir="rtl" lang="ar">
    <section className="admin-denied admin-login" aria-labelledby="admin-login-title">
      <h1 id="admin-login-title">دخول الإدارة</h1>
      <p>أدخل رمز PIN وكلمة المرور للمتابعة.</p>
      <form onSubmit={(event) => void submit(event)}>
        <label className="admin-field"><span>رمز PIN</span>
          <input type="password" autoComplete="off" value={pin} onChange={(event) => setPin(event.target.value)} data-testid="input-admin-pin" />
        </label>
        <label className="admin-field"><span>كلمة المرور</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} data-testid="input-admin-password" />
        </label>
        {error && <p className="admin-error" role="alert" data-testid="admin-login-error">{error}</p>}
        <div className="admin-dialog-actions">
          <Link href="/shop" className="admin-btn is-ghost" data-testid="link-back-store">العودة إلى المتجر</Link>
          <button type="submit" className="admin-btn" disabled={working} data-testid="button-admin-login">{working ? 'جارٍ التحقق...' : 'دخول'}</button>
        </div>
      </form>
    </section>
  </main>;
}
