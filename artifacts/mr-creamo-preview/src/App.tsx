import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ClerkProvider, SignIn, SignUp, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  getGetAdminStatusQueryKey,
  getGetCustomerOrderProfileQueryKey,
  getListProductCategoriesQueryKey,
  getListProductsQueryKey,
  useGetAdminStatus,
  useGetCustomerOrderProfile,
  useListProductCategories,
  useListProducts,
  useSaveCustomerOrderProfile,
  useSubmitPreviewCustomerOrder,
  useSubmitCustomerOrder,
  type CustomerOrderLookup,
  type CustomerOrderProfileInput,
  type CustomerOrderSubmissionInput,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import AdminPage from '@/pages/admin';
import { MessageCircle, RotateCw, ShoppingBasket, Store, Trash2, X } from 'lucide-react';
import { buildWhatsAppInquiryUrl } from '@/lib/whatsapp-order';
import { formatProductUnitDetails, getProductUnitPriceLabel } from '@/lib/product-units';
import {
  clearLegacyPreviewProducts,
  getPreviewCategories,
  type ProductCategoryOption,
} from '@/lib/preview-products';
import { Link, Redirect, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';

const queryClient = new QueryClient();
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const hasClerkConfig = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL
  ?? (import.meta.env.PROD ? `${window.location.origin}${basePath}/api/__clerk` : undefined);
const PENDING_PRODUCT_KEY = 'mr-creamo-pending-product';
const PREVIEW_ORDER_COOLDOWN_KEY = 'mr-creamo-preview-order-cooldown-until';
const PREVIEW_LAST_ORDER_KEY = 'mr-creamo-preview-last-order';
const ORDER_COOLDOWN_MS = 60_000;
const STOREFRONT_CATALOG_REFRESH_MS = 30_000;
const isLocalHost = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
const isLocalPreview = isLocalHost && !hasClerkConfig;

type SavedCustomerOrder = NonNullable<CustomerOrderLookup['profile']>;

interface OrderReviewSnapshot {
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    price: number;
    unitType: 'package' | 'bags';
    weight: string;
    packDescription: string | null;
  }>;
  totalItems: number;
  totalPrice: number;
}

function readPreviewOrderCooldown(): number {
  try {
    const savedUntil = Number(window.localStorage.getItem(PREVIEW_ORDER_COOLDOWN_KEY));
    return Number.isFinite(savedUntil) && savedUntil > Date.now() ? savedUntil : 0;
  } catch {
    return 0;
  }
}

function readPreviewLastOrder(): SavedCustomerOrder | null {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(PREVIEW_LAST_ORDER_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object' || !('shopName' in stored) || !('latestOrder' in stored)
      || typeof stored.shopName !== 'string' || !Array.isArray(stored.latestOrder)) return null;

    const latestOrder = stored.latestOrder.flatMap((item): CustomerOrderProfileInput['latestOrder'] => {
      if (!item || typeof item !== 'object' || !('productId' in item) || !('name' in item)
        || !('quantity' in item) || !('unitPrice' in item)
        || typeof item.productId !== 'string' || typeof item.name !== 'string'
        || !Number.isInteger(item.quantity) || item.quantity < 1
        || !Number.isInteger(item.unitPrice) || item.unitPrice < 0) return [];
      const category = 'category' in item && typeof item.category === 'string'
        ? item.category
        : undefined;
      return [{
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        ...(category ? { category } : {}),
        ...('categoryName' in item && typeof item.categoryName === 'string'
          ? { categoryName: item.categoryName }
          : {}),
        ...('categorySortOrder' in item && typeof item.categorySortOrder === 'number'
          ? { categorySortOrder: item.categorySortOrder }
          : {}),
        unitType: 'unitType' in item && item.unitType === 'bags' ? 'bags' : 'package',
        ...('weight' in item && typeof item.weight === 'string'
          ? { weight: item.weight }
          : {}),
        ...('packDescription' in item
          && (typeof item.packDescription === 'string' || item.packDescription === null)
          ? { packDescription: item.packDescription }
          : {}),
      }];
    });

    if (latestOrder.length === 0) return null;
    return { customerId: 'local-preview', shopName: stored.shopName, latestOrder };
  } catch {
    return null;
  }
}

// Colours for the drawn tub shown when a product has no photo (cycled by position).
const ART_PALETTES = [
  { color: '#d6a554', dark: '#a97532', lid: '#f5d997', scoop: '#f4e4c1', bg: '#f8edda', halo: '#fff9eb' },
  { color: '#62412f', dark: '#3c281f', lid: '#b78d6c', scoop: '#75452f', bg: '#f1e7df', halo: '#faf3ed' },
  { color: '#c65d69', dark: '#9d3f52', lid: '#efa7a6', scoop: '#edb3b4', bg: '#f8e8e9', halo: '#fff4f2' },
  { color: '#768b58', dark: '#4e693f', lid: '#c6d69b', scoop: '#b9c591', bg: '#edf1e4', halo: '#f8faef' },
];
const WHATSAPP_PHONE = '0991324510';
const WHATSAPP_COUNTRY_CODE = '963';

function Home({ signedIn, userId }: { signedIn: boolean; userId?: string }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [shopName, setShopName] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [shopNameDialogOpen, setShopNameDialogOpen] = useState(false);
  const [shopNameDraft, setShopNameDraft] = useState('');
  const [shopNameDialogError, setShopNameDialogError] = useState('');
  const [pendingShopProductId, setPendingShopProductId] = useState<string | null>(null);
  const [isSavingShopName, setIsSavingShopName] = useState(false);
  const [orderSaveError, setOrderSaveError] = useState('');
  const [orderSent, setOrderSent] = useState(false);
  const [submittedOrderSnapshot, setSubmittedOrderSnapshot] = useState<OrderReviewSnapshot | null>(null);
  const [restoreNotice, setRestoreNotice] = useState('');
  const [isSendingOrder, setIsSendingOrder] = useState(false);
  const [profileHydrated, setProfileHydrated] = useState(isLocalPreview);
  const [previewLastOrder, setPreviewLastOrder] = useState<SavedCustomerOrder | null>(
    () => isLocalPreview ? readPreviewLastOrder() : null,
  );
  const [previewCooldownUntil, setPreviewCooldownUntil] = useState(() => isLocalPreview ? readPreviewOrderCooldown() : 0);
  const [cooldownNow, setCooldownNow] = useState(Date.now);
  const [previewCategories, setPreviewCategories] = useState(getPreviewCategories);
  const [selectedCategory, setSelectedCategory] = useState('extra');
  const profileHydratedRef = useRef(false);
  const pendingAppliedRef = useRef(false);
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const profileQueryKey = getGetCustomerOrderProfileQueryKey();
  const customerOrderQuery = useGetCustomerOrderProfile({
    query: { enabled: !!userId && !isLocalPreview, queryKey: profileQueryKey },
  });
  const categoriesQuery = useListProductCategories({
    query: {
      queryKey: getListProductCategoriesQueryKey(),
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchInterval: STOREFRONT_CATALOG_REFRESH_MS,
      refetchIntervalInBackground: false,
    },
  });
  const productsQuery = useListProducts({
    query: {
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchInterval: STOREFRONT_CATALOG_REFRESH_MS,
      refetchIntervalInBackground: false,
    },
  });
  const products = productsQuery.data ?? [];
  const categories: readonly ProductCategoryOption[] = categoriesQuery.data
    ?? (isLocalPreview ? previewCategories : []);
  const canRestoreLastOrder = productsQuery.isSuccess;
  useEffect(() => {
    if (categories.length > 0 && !categories.some((category) => category.id === selectedCategory)) {
      setSelectedCategory(categories[0].id);
    }
  }, [categories, selectedCategory]);
  const storefrontCategories = categories;
  const categoryProducts = products.filter((product) => product.category === selectedCategory);
  const adminStatusQuery = useGetAdminStatus({
    query: { enabled: !!userId && !isLocalPreview, queryKey: getGetAdminStatusQueryKey() },
  });
  const isAdmin = adminStatusQuery.data?.isAdmin ?? false;
  const saveCustomerOrder = useSaveCustomerOrderProfile();
  const submitPreviewCustomerOrder = useSubmitPreviewCustomerOrder();
  const submitCustomerOrder = useSubmitCustomerOrder();
  const savedProfile = isLocalPreview ? previewLastOrder : customerOrderQuery.data?.profile ?? null;
  const serverCooldownUntil = customerOrderQuery.data?.cooldownUntil
    ? Date.parse(customerOrderQuery.data.cooldownUntil)
    : 0;
  const cooldownUntil = isLocalPreview ? previewCooldownUntil : serverCooldownUntil;
  const cooldownSecondsRemaining = Number.isFinite(cooldownUntil)
    ? Math.max(0, Math.ceil((cooldownUntil - cooldownNow) / 1000))
    : 0;
  // Once a shop name is saved it is shown as plain text and can no longer be edited here.
  const savedShopName = savedProfile?.shopName ?? '';
  const effectiveShopName = savedShopName || shopName.trim();

  useEffect(() => {
    if (isLocalPreview) {
      clearLegacyPreviewProducts();
      setPreviewCategories(getPreviewCategories());
    }
  }, []);

  useEffect(() => {
    if (storefrontCategories.some((category) => category.id === selectedCategory)) return;
    setSelectedCategory(storefrontCategories[0]?.id ?? '');
  }, [selectedCategory, storefrontCategories]);

  useEffect(() => {
    const now = Date.now();
    setCooldownNow(now);
    if (!Number.isFinite(cooldownUntil) || cooldownUntil <= now) return;
    const interval = window.setInterval(() => {
      const currentTime = Date.now();
      setCooldownNow(currentTime);
      if (currentTime >= cooldownUntil) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  useEffect(() => {
    if (isLocalPreview) {
      profileHydratedRef.current = true;
      setProfileHydrated(true);
      return;
    }
    if (!signedIn) {
      profileHydratedRef.current = false;
      pendingAppliedRef.current = false;
      setProfileHydrated(false);
      setShopName('');
      setQuantities({});
      return;
    }
    if (!userId || !customerOrderQuery.isFetched || profileHydratedRef.current) return;
    profileHydratedRef.current = true;
    setProfileHydrated(true);
    const profile = customerOrderQuery.data?.profile;
    if (profile) setShopName(profile.shopName);
  }, [signedIn, userId, customerOrderQuery.isFetched, customerOrderQuery.data]);

  useEffect(() => {
    if (!signedIn || !profileHydrated || pendingAppliedRef.current || products.length === 0) return;
    let pending = '';
    try {
      pending = window.sessionStorage.getItem(PENDING_PRODUCT_KEY) ?? '';
      window.sessionStorage.removeItem(PENDING_PRODUCT_KEY);
    } catch { /* session storage may be unavailable */ }
    if (!pending) return;
    pendingAppliedRef.current = true;
    if (products.some((product) => product.id === pending)) {
      if (!effectiveShopName) {
        setPendingShopProductId(pending);
        setShopNameDraft(shopName);
        setShopNameDialogOpen(true);
      } else {
        setQuantities((current) => ({ ...current, [pending]: (current[pending] || 0) + 1 }));
      }
      setLocation('/shop');
    }
  }, [signedIn, profileHydrated, products, effectiveShopName, shopName, setLocation]);

  useEffect(() => {
    if (!reviewOpen && !cartOpen && !shopNameDialogOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setReviewOpen(false);
        setCartOpen(false);
        setShopNameDialogOpen(false);
        setPendingShopProductId(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [reviewOpen, cartOpen, shopNameDialogOpen]);

  const selectedItems = useMemo(
    () => products.map((product) => ({ ...product, quantity: quantities[product.id] || 0 })).filter((product) => product.quantity > 0),
    [products, quantities],
  );
  const totalItems = selectedItems.reduce((sum, product) => sum + product.quantity, 0);
  const totalPrice = selectedItems.reduce((sum, product) => sum + product.price * product.quantity, 0);
  const whatsappInquiryUrl = buildWhatsAppInquiryUrl(WHATSAPP_PHONE, WHATSAPP_COUNTRY_CODE, effectiveShopName);
  const formatPrice = (price: number) => new Intl.NumberFormat('ar-SY').format(price);
  const latestOrder: CustomerOrderProfileInput['latestOrder'] = selectedItems.map((item) => ({
    productId: item.id,
    name: item.name,
    quantity: item.quantity,
    unitPrice: item.price,
    category: item.category,
    categoryName: categories.find((category) => category.id === item.category)?.name,
    categorySortOrder: categories.find((category) => category.id === item.category)?.sortOrder,
    unitType: item.unitType,
    weight: item.weight,
    packDescription: item.packDescription,
  }));
  const saveProfile = async (name: string, items = savedProfile?.latestOrder ?? []) => {
    if (!userId || !name.trim()) return;
    if (isLocalPreview) {
      setShopName(name.trim());
      return;
    }
    const input: CustomerOrderProfileInput = { shopName: name.trim(), latestOrder: items };
    const queued = saveQueueRef.current.catch(() => undefined).then(() => saveCustomerOrder.mutateAsync({ data: input }));
    saveQueueRef.current = queued;
    const profile = await queued;
    queryClient.setQueryData(profileQueryKey, (old: CustomerOrderLookup | undefined) => ({
      profile,
      cooldownUntil: old?.cooldownUntil ?? null,
    }));
  };
  const setQuantity = (id: string, value: number) => {
    setRestoreNotice('');
    setQuantities((current) => ({ ...current, [id]: Math.max(0, value) }));
  };
  const adjustQuantity = (id: string, change: number) => {
    if (!signedIn) {
      try { window.sessionStorage.setItem(PENDING_PRODUCT_KEY, id); } catch { /* route still works without storage */ }
      setLocation('/sign-in');
      return;
    }
    if (change > 0 && !effectiveShopName) {
      setPendingShopProductId(id);
      setShopNameDraft(shopName);
      setShopNameDialogError('');
      setShopNameDialogOpen(true);
      return;
    }
    setRestoreNotice('');
    setQuantities((current) => ({ ...current, [id]: Math.max(0, (current[id] || 0) + change) }));
  };
  const continueWithShopName = async () => {
    const name = shopNameDraft.trim();
    if (!name) {
      setShopNameDialogError('يرجى إدخال اسم المحل.');
      return;
    }
    setIsSavingShopName(true);
    setShopNameDialogError('');
    try {
      await saveProfile(name);
      setShopName(name);
      if (pendingShopProductId) {
        setQuantities((current) => ({ ...current, [pendingShopProductId]: (current[pendingShopProductId] || 0) + 1 }));
      }
      setPendingShopProductId(null);
      setShopNameDialogOpen(false);
    } catch {
      setShopNameDialogError('تعذر حفظ اسم المحل. حاول مرة أخرى.');
    } finally {
      setIsSavingShopName(false);
    }
  };
  const restoreLastOrder = () => {
    if (!savedProfile?.latestOrder.length || !canRestoreLastOrder) return;
    const savedItemsById = new Map(savedProfile.latestOrder.map((item) => [item.productId, item]));
    const unavailableCount = savedProfile.latestOrder.filter(
      (item) => !products.some((product) => product.id === item.productId),
    ).length;
    setQuantities(Object.fromEntries(products.map((product) => [
      product.id, savedItemsById.get(product.id)?.quantity ?? 0,
    ])));
    setRestoreNotice(unavailableCount
      ? `تمت استعادة المنتجات المتاحة بأسعارها الحالية؛ تم تجاهل ${formatPrice(unavailableCount)} منتج غير متاح.`
      : 'تمت استعادة الطلبية بأسعار المنتجات الحالية.');
  };
  const openOrderReview = () => {
    if (!signedIn) { setLocation('/sign-in'); return; }
    if (cooldownSecondsRemaining > 0) return;
    setOrderSaveError('');
    setOrderSent(false);
    setSubmittedOrderSnapshot(null);
    if (!effectiveShopName) {
      setPendingShopProductId(null);
      setShopNameDraft(shopName);
      setShopNameDialogError('');
      setShopNameDialogOpen(true);
      return;
    }
    setReviewOpen(true);
  };
  const submitOrderToTelegram = async () => {
    if (!userId || selectedItems.length === 0 || !effectiveShopName || cooldownSecondsRemaining > 0) return;
    setIsSendingOrder(true);
    setOrderSaveError('');
    setOrderSent(false);
    setSubmittedOrderSnapshot(null);
    const submission: CustomerOrderSubmissionInput = {
      shopName: effectiveShopName,
      latestOrder,
    };
    const savedOrder: SavedCustomerOrder = {
      customerId: savedProfile?.customerId ?? 'local-preview',
      shopName: effectiveShopName,
      latestOrder: submission.latestOrder,
    };
    const reviewSnapshot: OrderReviewSnapshot = {
      items: selectedItems.map((item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        price: item.price,
        unitType: item.unitType,
        weight: item.weight,
        packDescription: item.packDescription,
      })),
      totalItems,
      totalPrice,
    };
    try {
      const storageWarnings: string[] = [];
      if (isLocalPreview) {
        const result = await submitPreviewCustomerOrder.mutateAsync({ data: submission });
        if (!result.sent) throw new Error('Telegram did not accept the order.');
        const cooldownUntil = Date.parse(result.cooldownUntil);
        setPreviewCooldownUntil(cooldownUntil);
        setCooldownNow(Date.now());
        try {
          window.localStorage.setItem(PREVIEW_ORDER_COOLDOWN_KEY, String(cooldownUntil));
        } catch {
          storageWarnings.push('تعذر حفظ فترة الانتظار على هذا الجهاز.');
        }
        try {
          window.localStorage.setItem(PREVIEW_LAST_ORDER_KEY, JSON.stringify(savedOrder));
        } catch {
          storageWarnings.push('تعذر حفظ آخر طلبية على هذا الجهاز.');
        }
        setPreviewLastOrder(savedOrder);
      } else {
        const result = await submitCustomerOrder.mutateAsync({ data: submission });
        queryClient.setQueryData(profileQueryKey, result);
      }
      setSubmittedOrderSnapshot(reviewSnapshot);
      setQuantities({});
      setOrderSent(true);
      if (storageWarnings.length > 0) setOrderSaveError(`تم إرسال الطلبية، لكن ${storageWarnings.join(' ')}`);
    } catch (error) {
      if (!isLocalPreview) await queryClient.invalidateQueries({ queryKey: profileQueryKey });
      const errorDetails = error && typeof error === 'object'
        ? error as { status?: number; headers?: Headers; response?: { status?: number; headers?: Headers } }
        : {};
      const status = errorDetails.status ?? errorDetails.response?.status;
      if (!isLocalPreview && status === 400) await queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
      if (isLocalPreview && status === 429) {
        const retryAfter = Number(
          errorDetails.headers?.get('Retry-After')
            ?? errorDetails.response?.headers?.get('Retry-After'),
        );
        const cooldownUntil = Date.now()
          + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : ORDER_COOLDOWN_MS);
        setPreviewCooldownUntil(cooldownUntil);
        setCooldownNow(Date.now());
        try {
          window.localStorage.setItem(PREVIEW_ORDER_COOLDOWN_KEY, String(cooldownUntil));
        } catch {
          setOrderSaveError('يرجى الانتظار حتى انتهاء مهلة الدقيقة قبل إرسال طلبية أخرى.');
        }
      }
      setOrderSaveError(status === 429
        ? 'يرجى الانتظار حتى انتهاء مهلة الدقيقة قبل إرسال طلبية أخرى.'
        : status === 503
          ? 'إرسال الطلبات إلى تيليغرام غير مُهيأ على الخادم.'
          : status === 502
            ? 'تعذر إرسال الطلبية إلى تيليغرام. لم يتم حفظها، حاول مجدداً.'
            : status === 413
              ? 'تفاصيل الطلب كبيرة جداً لإرسالها. قلل الأصناف أو الكميات.'
            : status === 400
              ? isLocalPreview
                ? 'تعذر إرسال تفاصيل الطلب. راجع الطلب وحاول مجدداً.'
                : 'أحد المنتجات لم يعد متوفراً. تم تحديث القائمة، راجع طلبك وحاول مجدداً.'
              : status === 404 && isLocalPreview
                ? 'إرسال الطلبات غير مفعّل لمعاينة التطوير على الخادم.'
              : 'تعذر إرسال الطلبية الآن. تحقق من اتصالك وحاول مجدداً.');
    } finally {
      setIsSendingOrder(false);
    }
  };

  return (
    <main className="order-page" dir="rtl" lang="ar">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-seal"><img src={`${basePath}/mr-creamo-logo.jpeg`} alt="Mr. Creamo" /></div>
          <div>
            <div className="brand-title">مستر كريمو - طلبات الجملة</div>
            <div className="brand-caption">طلبات الجملة للمطاعم والمحلات</div>
          </div>
        </div>
        {signedIn && <AccountControls isAdmin={isAdmin} />}
      </header>

      {signedIn && effectiveShopName && <section className="details-wrap" aria-labelledby="order-details-title">
        <div className="order-details">
          <div className="order-details-heading">
            <span className="order-details-icon" aria-hidden="true"><Store size={17} strokeWidth={2.2} /></span>
            <div>
              <h2 id="order-details-title" className="details-title">بيانات الطلب</h2>
              <p>اسم المحل المرتبط بطلبك</p>
            </div>
          </div>
          <div className="shop-readonly" data-testid="text-shop-name">
            <span>اسم المحل</span>
            <strong>{effectiveShopName}</strong>
          </div>
        </div>
      </section>}

      <section aria-labelledby="catalog-title">
        <div className="catalog-heading">
          <div><h2 id="catalog-title">نكهاتنا بالجملة</h2><p>اختر الكمية المطلوبة لكل نكهة</p></div>

        </div>
        {categoriesQuery.isLoading && <p className="catalog-note" role="status">جارٍ تحميل التصنيفات...</p>}
        {categoriesQuery.isError && <p className="catalog-note is-error" role="alert">تعذر تحميل تصنيفات المنتجات. حدّث الصفحة وحاول مجدداً.</p>}
        {storefrontCategories.length > 0 && <div className="catalog-categories" role="tablist" aria-label="تصنيفات المنتجات">
          {storefrontCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={selectedCategory === category.id}
              className={selectedCategory === category.id ? 'is-active' : ''}
              onClick={() => setSelectedCategory(category.id)}
              data-testid={`tab-category-${category.id}`}
            >
              {category.name}
            </button>
          ))}
        </div>}
        {productsQuery.isLoading && <p className="catalog-note" role="status">جارٍ تحميل المنتجات...</p>}
        {productsQuery.isError && <p className="catalog-note is-error" role="alert">تعذر تحميل المنتجات. حدّث الصفحة وحاول مجدداً.</p>}
        {(productsQuery.isSuccess || (isLocalPreview && productsQuery.isError)) && products.length === 0
          && <p className="catalog-note">لا توجد منتجات متاحة حالياً.</p>}
        {storefrontCategories.length > 0 && categoryProducts.length === 0
          && <p className="catalog-note">لا توجد منتجات في هذا التصنيف حالياً.</p>}
        <div className="products-grid">
          {categoryProducts.map((product, index) => {
            const quantity = quantities[product.id] || 0;
            const palette = ART_PALETTES[index % ART_PALETTES.length];
            return <article className="product-card" key={product.id}>
              <div className={`product-art${product.imageUrl ? ' has-image' : ''}`} style={{ '--art-bg': palette.bg, '--art-halo': palette.halo, '--tub-color': palette.color, '--tub-dark': palette.dark, '--lid': palette.lid, '--scoop': palette.scoop } as CSSProperties} aria-label={`صورة ${product.name}`} role="img">
                {product.imageUrl
                  ? <img src={product.imageUrl} alt="" loading="lazy" />
                  : <><span className="art-caption">MR. CREAMO</span><span className="tub-scoop" /><span className="tub" /></>}
                <span className="wholesale-badge">سعر<br />جملة</span>
              </div>
              <div className="product-title">{product.name}</div>
              <div className="product-unit-details" data-testid={`text-unit-details-${product.id}`}>
                {formatProductUnitDetails(product.unitType, product.weight, product.packDescription)}
              </div>
              {product.description && <div className="product-sub">{product.description}</div>}
              {product.ingredients && <div className="product-ingredients"><b>المكونات:</b> {product.ingredients}</div>}
              <div className="price-row"><span className="product-price">{formatPrice(product.price)}</span><span className="price-unit">ل.س / {getProductUnitPriceLabel(product.unitType, product.packDescription)}</span></div>
              <div className="controls-row">
                <div className="qty-control" aria-label={`كمية ${product.name}`}>
                  <button data-testid={`button-increase-${product.id}`} type="button" aria-label={`زيادة ${product.name}`} onClick={() => adjustQuantity(product.id, 1)}>+</button>
                  <span className="qty-value" data-testid={`text-quantity-${product.id}`} aria-live="polite">{formatPrice(quantity)}</span>
                  <button data-testid={`button-decrease-${product.id}`} type="button" aria-label={`إنقاص ${product.name}`} disabled={!signedIn} onClick={() => adjustQuantity(product.id, -1)}>−</button>
                </div>
                <button className="clear-button" data-testid={`button-clear-${product.id}`} type="button" aria-label={`مسح كمية ${product.name}`} disabled={!signedIn || quantity === 0} onClick={() => setQuantity(product.id, 0)}><Trash2 size={15} /></button>
              </div>
            </article>;
          })}
        </div>
        {signedIn && <section className="reorder-wrap" aria-label="إعادة الطلب">
          <button className="reorder-button" data-testid="button-restore-order" onClick={restoreLastOrder} type="button" disabled={!profileHydrated || !savedProfile?.latestOrder.length || !canRestoreLastOrder}>
            <span className="reorder-mark"><RotateCw size={16} strokeWidth={2.5} /></span>
            إعادة آخر طلبية محفوظة
          </button>
          <p className="last-order-status" id="last-order-status" data-testid="status-last-order" role="status">
            {restoreNotice || (!profileHydrated ? 'جارٍ تحميل الطلبية السابقة...' : customerOrderQuery.isError ? 'تعذر تحميل الطلبية السابقة من قاعدة البيانات.' : savedProfile?.latestOrder.length ? `${formatPrice(savedProfile.latestOrder.reduce((sum, item) => sum + item.quantity, 0))} وحدة في آخر طلبية محفوظة` : 'ستظهر آخر طلبية هنا بعد إرسال أول طلب.')}
          </p>
        </section>}
      </section>

      {shopNameDialogOpen && <div className="dialog-scrim" data-testid="dialog-shop-name-scrim" onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSavingShopName) {
          setShopNameDialogOpen(false);
          setPendingShopProductId(null);
        }
      }}>
        <section className="review-dialog shop-name-dialog" role="dialog" aria-modal="true" aria-labelledby="shop-name-dialog-title" dir="rtl">
          <div className="dialog-header">
            <div><h2 id="shop-name-dialog-title">بيانات المحل</h2><p>اكتب اسم المحل للمتابعة بالطلب.</p></div>
            <button type="button" className="close-dialog" aria-label="إغلاق" disabled={isSavingShopName} onClick={() => { setShopNameDialogOpen(false); setPendingShopProductId(null); }}><X size={19} /></button>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); void continueWithShopName(); }}>
            <label className="order-field-label" htmlFor="shop-name-dialog-input">اسم المحل <span className="required-mark">*</span></label>
            <input
              id="shop-name-dialog-input"
              className="shop-name-input"
              type="text"
              autoFocus
              autoComplete="organization"
              maxLength={80}
              placeholder="اكتب اسم المحل"
              value={shopNameDraft}
              onChange={(event) => { setShopNameDraft(event.target.value); setShopNameDialogError(''); }}
              aria-invalid={Boolean(shopNameDialogError)}
              aria-describedby={shopNameDialogError ? 'shop-name-dialog-error' : undefined}
              data-testid="input-shop-name-dialog"
            />
            {shopNameDialogError && <p className="details-error" id="shop-name-dialog-error" role="alert">{shopNameDialogError}</p>}
            <div className="dialog-actions">
              <button type="button" className="keep-editing" disabled={isSavingShopName} onClick={() => { setShopNameDialogOpen(false); setPendingShopProductId(null); }}>إلغاء</button>
              <button type="submit" className="review-confirm" disabled={isSavingShopName} data-testid="button-save-shop-name">{isSavingShopName ? 'جارٍ الحفظ...' : 'متابعة'}</button>
            </div>
          </form>
        </section>
      </div>}

      <footer className="bottom-bar">
        <div className="bottom-actions">
          <div className="total-box" aria-live="polite"><span>إجمالي الوحدات: {formatPrice(totalItems)}</span><strong data-testid="text-order-total">الإجمالي: {formatPrice(totalPrice)} ل.س</strong></div>
          <button className="submit-button" data-testid="button-send-order" type="button" disabled={totalItems === 0 || (signedIn && (cooldownSecondsRemaining > 0 || !profileHydrated))} onClick={openOrderReview}>
            {signedIn && cooldownSecondsRemaining > 0 ? `انتظر ${formatPrice(cooldownSecondsRemaining)} ثانية` : 'إرسال الطلبية'}
          </button>
        </div>
      </footer>

      <button className="basket-tab" data-testid="button-open-cart" type="button" aria-label={`عرض السلة، ${formatPrice(totalItems)} وحدة`} onClick={() => setCartOpen(true)}>
        <ShoppingBasket size={20} aria-hidden="true" /><span>السلة</span><span className="basket-count" data-testid="badge-cart-quantity">{formatPrice(totalItems)}</span>
      </button>
      <a className="floating-whatsapp" data-testid="link-whatsapp-inquiry" href={whatsappInquiryUrl} target="_blank" rel="noopener noreferrer" aria-label="تواصل عبر واتساب للاستفسار أو تعديل طلب">
        <MessageCircle size={21} strokeWidth={2.5} /><span>استفسار أو تعديل طلب</span>
      </a>

      {cartOpen && <div className="dialog-scrim" data-testid="dialog-cart-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false); }}>
        <section className="review-dialog cart-dialog" data-testid="dialog-cart" role="dialog" aria-modal="true" aria-labelledby="cart-title" dir="rtl">
          <div className="dialog-header"><div><h2 id="cart-title">سلة الطلبية</h2><p>راجع النكهات والكميات قبل المتابعة</p></div><button className="close-dialog" data-testid="button-close-cart" type="button" aria-label="إغلاق السلة" onClick={() => setCartOpen(false)}><X size={19} /></button></div>
          {selectedItems.length ? <>
            <div className="cart-lines">{selectedItems.map((item) => <div className="cart-line" data-testid={`row-cart-${item.id}`} key={item.id}>
              <div className="cart-line-main">
                <strong>{item.name}</strong>
                <span>{formatPrice(item.price)} ل.س / {getProductUnitPriceLabel(item.unitType, item.packDescription)}</span>
                <small className="cart-unit-details">{formatProductUnitDetails(item.unitType, item.weight, item.packDescription)}</small>
              </div>
              <div className="cart-line-controls">
                <div className="qty-control" aria-label={`كمية ${item.name}`}><button type="button" data-testid={`button-cart-increase-${item.id}`} aria-label={`زيادة ${item.name}`} onClick={() => adjustQuantity(item.id, 1)}>+</button><span className="qty-value">{formatPrice(item.quantity)}</span><button type="button" data-testid={`button-cart-decrease-${item.id}`} aria-label={`إنقاص ${item.name}`} onClick={() => adjustQuantity(item.id, -1)}>−</button></div>
                <strong data-testid={`text-cart-subtotal-${item.id}`}>{formatPrice(item.price * item.quantity)} ل.س</strong>
              </div>
            </div>)}</div>
            <div className="cart-total" data-testid="text-cart-total"><span>إجمالي الكمية <strong>{formatPrice(totalItems)} وحدة</strong></span><span>الإجمالي <strong>{formatPrice(totalPrice)} ل.س</strong></span></div>
          </> : <div className="empty-review" data-testid="empty-cart"><strong>السلة فارغة حالياً</strong>اختر الكمية من النكهات لإضافتها إلى طلبك.</div>}
          {!signedIn && <p className="cart-account-note" data-testid="text-cart-account-gate">سجّل الدخول لإضافة النكهات إلى طلبك.</p>}
          <div className="dialog-actions"><button className="keep-editing" data-testid="button-continue-shopping" type="button" onClick={() => setCartOpen(false)}>متابعة التسوق</button><button className="review-confirm" data-testid="button-cart-checkout" type="button" disabled={totalItems === 0} onClick={() => { setCartOpen(false); openOrderReview(); }}>{signedIn ? 'متابعة الطلب' : 'تسجيل الدخول للمتابعة'}</button></div>
        </section>
      </div>}

      {reviewOpen && <div className="dialog-scrim" data-testid="dialog-order-review-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setReviewOpen(false); }}>
        <section className="review-dialog" data-testid="dialog-order-review" role="dialog" aria-modal="true" aria-labelledby="review-title" dir="rtl">
          <div className="dialog-header"><div><h2 id="review-title">مراجعة الطلبية</h2><p>تأكد من الأصناف والكميات قبل إرسال الطلبية</p></div><button className="close-dialog" data-testid="button-close-review" type="button" aria-label="إغلاق" onClick={() => setReviewOpen(false)}><X size={19} /></button></div>
          <div className="review-name"><span>اسم المحل</span><strong>{effectiveShopName}</strong></div>
          <div className="review-list">{(orderSent && submittedOrderSnapshot ? submittedOrderSnapshot.items : selectedItems).map((item) => <div className="review-line" key={item.id}><span>{item.name} · {formatPrice(item.quantity)} {getProductUnitPriceLabel(item.unitType, item.packDescription)}<small className="review-unit-details">{formatProductUnitDetails(item.unitType, item.weight, item.packDescription)}</small></span><span>{formatPrice(item.price * item.quantity)} ل.س</span></div>)}</div>
          <div className="review-total"><span>الإجمالي · {formatPrice(orderSent && submittedOrderSnapshot ? submittedOrderSnapshot.totalItems : totalItems)} وحدة</span><strong>{formatPrice(orderSent && submittedOrderSnapshot ? submittedOrderSnapshot.totalPrice : totalPrice)} ل.س</strong></div>
          {orderSaveError && <p className="order-save-error" data-testid="status-order-submit-error" role="alert">{orderSaveError}</p>}
          {orderSent && <p className="order-success" data-testid="status-order-submit-success" role="status">تم ارسال الطلب بنجاح</p>}
          <p className="sample-warning">بعد التأكيد تُرسل تفاصيل الطلب مباشرة إلى تيليغرام، ويبقى المتجر مفتوحاً.</p>
          <div className="dialog-actions"><button className="keep-editing" data-testid="button-edit-order" type="button" onClick={() => setReviewOpen(false)}>العودة للتعديل</button><button className="review-confirm" data-testid="button-confirm-telegram-order" type="button" disabled={isSendingOrder || !profileHydrated || cooldownSecondsRemaining > 0} onClick={() => void submitOrderToTelegram()}>{isSendingOrder ? 'جارٍ الإرسال إلى تيليغرام...' : cooldownSecondsRemaining > 0 ? `انتظر ${formatPrice(cooldownSecondsRemaining)} ثانية` : 'تأكيد وإرسال الطلبية'}</button></div>
        </section>
      </div>}
    </main>
  );
}

function AccountControls({ isAdmin }: { isAdmin: boolean }) {
  if (isLocalPreview) return null;
  const { user } = useUser();
  const { signOut } = useClerk();
  return <div className="account-controls" data-testid="account-controls">
    {isAdmin && <Link href="/admin" className="admin-link" data-testid="link-admin">لوحة الإدارة</Link>}
    <span className="account-name" data-testid="text-account-name">{user?.fullName || user?.primaryEmailAddress?.emailAddress || 'حساب المحل'}</span>
    <button type="button" className="signout-button" data-testid="button-sign-out" onClick={() => void signOut({ redirectUrl: basePath || '/' })}>تسجيل الخروج</button>
  </div>;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded) return <div className="auth-loading" aria-label="جارٍ التحقق من الحساب"><span /></div>;
  if (isSignedIn) return <Redirect to="/shop" />;
  return <Home signedIn={false} />;
}

function ShopRoute() {
  const { isLoaded, isSignedIn, user } = useUser();
  if (!isLoaded) return <div className="auth-loading" aria-label="جارٍ التحقق من الحساب"><span /></div>;
  if (!isSignedIn) return <Redirect to="/" />;
  return <Home signedIn userId={user?.id} />;
}

function AdminRoute() {
  const { isLoaded, isSignedIn } = useUser();
  if (!isLoaded) return <div className="auth-loading" aria-label="جارٍ التحقق من الحساب"><span /></div>;
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  return <AdminPage />;
}

function SignInPage() {
  return <div className="auth-page" dir="rtl" lang="ar"><div className="auth-intro"><div className="brand-seal"><img src={`${basePath}/mr-creamo-logo.jpeg`} alt="Mr. Creamo" /></div><p>طلبات الجملة تبدأ من هنا</p></div><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} forceRedirectUrl={`${basePath}/shop`} /></div>;
}

function SignUpPage() {
  return <div className="auth-page" dir="rtl" lang="ar"><div className="auth-intro"><div className="brand-seal"><img src={`${basePath}/mr-creamo-logo.jpeg`} alt="Mr. Creamo" /></div><p>أنشئ حساباً لمحلّك وابدأ طلبات الجملة</p></div><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} forceRedirectUrl={`${basePath}/shop`} /></div>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const cache = useQueryClient();
  const previousId = useRef<string | null | undefined>(undefined);
  useEffect(() => addListener(({ user }) => {
    const currentId = user?.id ?? null;
    if (previousId.current !== undefined && previousId.current !== currentId) cache.clear();
    previousId.current = currentId;
  }), [addListener, cache]);
  return null;
}

function Router() {
  const [, setLocation] = useLocation();
  const stripBase = (path: string) => basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
  if (isLocalPreview) {
    return <Switch>
      <Route path="/" component={() => <Home signedIn userId="local-preview" />} />
      <Route path="/shop" component={() => <Home signedIn userId="local-preview" />} />
      <Route path="/sign-in/*?" component={() => <Home signedIn userId="local-preview" />} />
      <Route path="/sign-up/*?" component={() => <Home signedIn userId="local-preview" />} />
      <Route path="/admin" component={AdminPage} />
      <Route component={NotFound} />
    </Switch>;
  }
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    appearance={{
      theme: shadcn,
      cssLayerName: 'clerk',
      options: { logoPlacement: 'inside', logoLinkUrl: basePath || '/', logoImageUrl: `${window.location.origin}${basePath}/mr-creamo-logo.jpeg` },
      variables: {
        colorPrimary: '#16498a', colorForeground: '#243348', colorMutedForeground: '#66758a',
        colorDanger: '#ad3936', colorBackground: '#ffffff', colorInput: '#ffffff',
        colorInputForeground: '#243348', colorNeutral: '#243348', fontFamily: 'Cairo, sans-serif', borderRadius: '0.75rem',
      },
      elements: {
        rootBox: 'w-full flex justify-center',
        cardBox: 'bg-white rounded-2xl w-[440px] max-w-full overflow-hidden',
        card: '!shadow-none !border-0 !bg-transparent !rounded-none',
        footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
        headerTitle: 'text-[#16498a] font-extrabold', headerSubtitle: 'text-[#66758a]',
        socialButtonsBlockButtonText: 'text-[#243348] font-semibold', formFieldLabel: 'text-[#243348] font-bold',
        footerActionLink: 'text-[#16498a] font-bold', footerActionText: 'text-[#66758a]',
        dividerText: 'text-[#66758a]', identityPreviewEditButton: 'text-[#16498a]',
        formFieldSuccessText: 'text-[#287b49]', alertText: 'text-[#ad3936]',
        logoBox: 'rounded-full', logoImage: 'object-contain', socialButtonsBlockButton: 'border-[#dce4ec] bg-white',
        formButtonPrimary: 'bg-[#16498a] text-white font-bold', formFieldInput: 'border-[#cbd5e1] bg-white text-[#243348]',
        footerAction: 'text-[#66758a]', dividerLine: 'bg-[#e1e7ee]', alert: 'border-[#f0cbc5]',
        otpCodeFieldInput: 'border-[#cbd5e1] text-[#243348]', formFieldRow: 'text-[#243348]', main: 'text-[#243348]',
      },
    }}
    localization={{
      locale: 'ar',
      signIn: { start: { title: 'مرحباً بعودتك', subtitle: 'سجّل الدخول لمتابعة طلبات محلك' } },
      signUp: { start: { title: 'أنشئ حساب المحل', subtitle: 'سجّل حسابك لبدء طلبات الجملة' } },
    }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <ClerkQueryClientCacheInvalidator />
    <Switch>
      <Route path="/" component={HomeRedirect} />
      <Route path="/sign-in/*?" component={SignInPage} />
      <Route path="/sign-up/*?" component={SignUpPage} />
      <Route path="/shop" component={ShopRoute} />
      <Route path="/admin" component={AdminRoute} />
      <Route component={NotFound} />
    </Switch>
  </ClerkProvider>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <WouterRouter base={basePath}>
        <RoutedErrorBoundary><Router /></RoutedErrorBoundary>
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  </QueryClientProvider>;
}

export default App;
