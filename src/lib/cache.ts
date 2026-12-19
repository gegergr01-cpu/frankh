import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';
import {
  INSTALL_SERVICE_SLUG,
  DISPOSAL_SERVICE_SLUG,
  SERVICE_PRODUCT_SLUGS,
  getServiceDisplayMeta,
  type ServiceAddonProduct,
} from '@/lib/services';

// Sensitive secret keys that must NEVER be leaked to public cache or RSC props
const HIDDEN_SETTING_KEYS = new Set([
  'STRIPE_SECRET_KEY',
  'PAYPAL_SECRET',
  'CRON_SECRET',
  'SMTP_PASSWORD',
  'SMTP_PASS',
  'SMTP_USER',
  'SMTP_HOST',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SETUP_TOKEN',
  'RESEND_API_KEY',
  'CLOUDINARY_API_SECRET',
  'R2_SECRET_ACCESS_KEY',
  'R2_ACCESS_KEY_ID',
  'WOOCOMMERCE_CONSUMER_SECRET',
  'WOOCOMMERCE_CONSUMER_KEY',
]);

function isSensitiveKey(key: string): boolean {
  if (HIDDEN_SETTING_KEYS.has(key)) return true;
  const upper = key.toUpperCase();
  if (upper.startsWith('NEXT_PUBLIC_')) return false;
  return upper.includes('SECRET') || upper.includes('PASSWORD') || upper.endsWith('_PASS');
}

// Helper to get raw settings (excluding sensitive payment/service credentials and heavy admin-only drafts)
async function fetchSettings() {
  const settingsDb = await prisma.setting.findMany({
    where: {
      key: { notIn: ['PREVIEW_LAYOUT_DRAFT', 'PREVIEW_FONT_DRAFT'] },
    },
  });
  return settingsDb
    .filter(s => !isSensitiveKey(s.key))
    .reduce((acc, s) => ({ ...acc, [s.key]: s.value }), {} as Record<string, string>);
}

// Cached version of settings (24h TTL — invalidated immediately on admin save via updateTag('settings'))
export const getCachedSettings = unstable_cache(
  async () => fetchSettings(),
  ['global-settings'],
  { tags: ['settings'], revalidate: 86400 }
);

// We need a helper for dynamic tags per slug since unstable_cache tags must be statically defined in the wrapper
// A common pattern is a factory function:
export const getCachedProductBySlug = async (slug: string) => {
  let decodedSlug = slug;
  try { decodedSlug = decodeURIComponent(slug); } catch (e) { }

  return unstable_cache(
    async () => {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(slug);

      const reEncodedLower = encodeURIComponent(decodedSlug).toLowerCase();
      const reEncodedUpper = encodeURIComponent(decodedSlug);
      const encodedSlugLower = encodeURIComponent(slug).toLowerCase();
      const encodedSlugUpper = encodeURIComponent(slug);

      const candidates = Array.from(new Set([
        slug,
        slug.toLowerCase(),
        decodedSlug,
        decodedSlug.toLowerCase(),
        reEncodedLower,
        reEncodedUpper,
        encodedSlugLower,
        encodedSlugUpper,
      ])).filter(Boolean);

      const orConditions: any[] = candidates.flatMap(c => [
        { slug: c },
        { slug: { equals: c, mode: 'insensitive' } }
      ]);

      if (isUuid) {
        orConditions.push({ id: slug });
      }

      const productDetailInclude = {
        categories: {
          select: { id: true, name: true, slug: true, parentId: true },
        },
        Product_ForceSales_A: {
          select: {
            id: true,
            title: true,
            slug: true,
            price: true,
            compareAtPrice: true,
            images: true,
            discountLabel: true,
          },
        },
        Product_SaleTogether_A: {
          select: {
            id: true,
            title: true,
            slug: true,
            price: true,
            compareAtPrice: true,
            images: true,
            discountLabel: true,
          },
        },
        brand: {
          select: { id: true, name: true, slug: true, logo: true },
        },
        tags: {
          select: { id: true, name: true, slug: true },
        },
        reviews: {
          where: { isApproved: true },
          orderBy: { createdAt: 'desc' as const },
          select: {
            id: true,
            productId: true,
            rating: true,
            comment: true,
            createdAt: true,
            reviewerName: true,
            user: { select: { email: true } },
          },
        },
      };

      let product = await prisma.product.findFirst({
        where: {
          isDeleted: false,
          OR: orConditions
        },
        include: productDetailInclude,
      });

      // SEO Migration Fallback 1: If not found, check if a product exists with slug matching `${decodedSlug}-*` (suffix appended during WP/WooCommerce import)
      if (!product) {
        product = await prisma.product.findFirst({
          where: {
            isDeleted: false,
            OR: [
              { slug: { startsWith: `${decodedSlug}-`, mode: 'insensitive' } },
              { slug: { startsWith: `${reEncodedLower}-`, mode: 'insensitive' } }
            ]
          },
          include: productDetailInclude,
        });
      }

      // SEO Migration Fallback 2: If not found and input slug ends with numeric suffix (e.g. `-481`), check without suffix
      if (!product && /-\d+$/.test(decodedSlug)) {
        const strippedSlug = decodedSlug.replace(/-\d+$/, '');
        const strippedReEncoded = encodeURIComponent(strippedSlug).toLowerCase();
        product = await prisma.product.findFirst({
          where: {
            isDeleted: false,
            OR: [
              { slug: { equals: strippedSlug, mode: 'insensitive' } },
              { slug: { equals: strippedReEncoded, mode: 'insensitive' } }
            ]
          },
          include: productDetailInclude,
        });
      }

      if (!product) return null;

      // RGPD: Never leak raw emails to client RSC payload
      const sanitizedReviews = product.reviews.map(r => ({
        id: r.id,
        productId: r.productId,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        reviewerName: r.reviewerName || (r.user?.email ? r.user.email.split('@')[0] : 'Client'),
      }));

      return {
        ...product,
        reviews: sanitizedReviews,
      };
    },
    ['product-details', decodedSlug.toLowerCase()],
    { tags: ['products', `product-${decodedSlug.toLowerCase()}`], revalidate: 86400 }
  )();
};

export const getCachedRelatedProducts = async (categoryIds: string[], excludeProductId: string) => {
  if (!categoryIds || categoryIds.length === 0) return [];
  // Cache by category set ONLY (reused across all products in the same category instead of 1,600+ distinct cache keys)
  // and select lightweight card fields only (never transfer full HTML descriptions or variation JSON)
  const sortedIds = [...categoryIds].sort();
  const pool = await unstable_cache(
    async () =>
      prisma.product.findMany({
        where: {
          isDeleted: false,
          categories: { some: { id: { in: sortedIds } } },
        },
        select: PRODUCT_CARD_SELECT,
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
    ['related-products-by-cat', sortedIds.join(',')],
    { tags: ['products'], revalidate: 86400 }
  )();

  return pool.filter((p) => p.id !== excludeProductId).slice(0, 4);
};

// Minimal projection for product cards/catalogs — excludes heavy HTML description, attributes and logs
export const PRODUCT_CARD_SELECT = {
  id: true,
  title: true,
  slug: true,
  price: true,
  compareAtPrice: true,
  images: true,
  discountLabel: true,
  isBestSeller: true,
  isDealOfTheDay: true,
  gtin: true,
  brand: { select: { name: true } },
  categories: { select: { id: true, name: true, slug: true } },
  reviews: { select: { rating: true } }
} as const;

// Minimal projection for blog card lists — excludes heavy HTML content
export const ARTICLE_CARD_SELECT = {
  id: true,
  title: true,
  slug: true,
  image: true,
  excerpt: true,
  category: true,
  createdAt: true,
  authorName: true,
  _count: { select: { comments: { where: { isApproved: true } } } }
} as const;

// Caching for Homepage best sellers
export const getCachedBestSellers = unstable_cache(
  async () => prisma.product.findMany({
    where: { isBestSeller: true, isDeleted: false },
    take: 8,
    select: PRODUCT_CARD_SELECT
  }),
  ['home-best-sellers'],
  { tags: ['products'], revalidate: 86400 }
);

// Caching for Homepage latest products
export const getCachedLatestProducts = unstable_cache(
  async () => prisma.product.findMany({
    where: { isDeleted: false },
    take: 8,
    orderBy: { createdAt: 'desc' },
    select: PRODUCT_CARD_SELECT
  }),
  ['home-latest-products'],
  { tags: ['products'], revalidate: 86400 }
);

// Caching categories tree (only categories with >0 products, structured hierarchically)
export const getCachedCategoriesTree = unstable_cache(
  async () => {
    const allCategories = await prisma.category.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        parentId: true,
        _count: {
          select: { products: true }
        }
      },
      orderBy: { name: 'asc' }
    });

    // Only keep categories that have at least 1 product
    const withProducts = allCategories.filter(c => c._count.products > 0);

    // Organize hierarchically: roots first, followed by their children
    const roots = withProducts.filter(c => !c.parentId);
    const children = withProducts.filter(c => c.parentId);

    const childrenByParent = new Map<string, typeof withProducts>();
    for (const child of children) {
      if (child.parentId) {
        if (!childrenByParent.has(child.parentId)) {
          childrenByParent.set(child.parentId, []);
        }
        childrenByParent.get(child.parentId)!.push(child);
      }
    }

    const result: Array<{ id: string; name: string; slug: string | null; parentId: string | null }> = [];

    function addChildren(parentId: string) {
      const directChildren = childrenByParent.get(parentId) || [];
      for (const ch of directChildren) {
        result.push({
          id: ch.id,
          name: ch.name,
          slug: ch.slug,
          parentId: ch.parentId
        });
        addChildren(ch.id);
      }
    }

    for (const root of roots) {
      result.push({
        id: root.id,
        name: root.name,
        slug: root.slug,
        parentId: null
      });
      addChildren(root.id);
    }

    // Include any remaining child category whose root had 0 direct products
    for (const ch of children) {
      if (!result.find(r => r.id === ch.id)) {
        result.push({
          id: ch.id,
          name: ch.name,
          slug: ch.slug,
          parentId: ch.parentId
        });
      }
    }

    return result;
  },
  ['header-categories-with-products'],
  { tags: ['categories', 'products'], revalidate: 86400 }
);

export const getCachedProductCounts = unstable_cache(
  async () => {
    const [newCount, hotCount, saleCount] = await Promise.all([
      prisma.product.count(),
      prisma.product.count({ where: { orderItems: { some: {} } } }),
      prisma.product.count({ where: { compareAtPrice: { not: null } } })
    ]);
    return { newCount, hotCount, saleCount };
  },
  ['layout-product-counts'],
  { tags: ['products'], revalidate: 86400 }
);

// Slugs for homepage section feeds
const HOMEPAGE_GROSS_WASCHEN_SLUGS = [
  'waschmaschinen', 'frontlader-waschmaschinen', 'toplader-waschmaschinen', 'waschtrockner', 'freistehende-waschtrockner', 'trockner', 'waermepumpentrockner', 'kondenstrockner', 'ablufttrockner'
];
const HOMEPAGE_GROSS_GESCHIRR_SLUGS = [
  'geschirrspueler', 'einbau-geschirrspueler', 'vollintegrierbare-geschirrspueler', 'teilintegrierbare-geschirrspueler', 'unterbaugeschirrspueler', 'freistehende-geschirrspueler', 'standgeschirrspueler'
];
const HOMEPAGE_GROSS_KOCHEN_SLUGS = [
  'herde', 'kochfelder', 'induktions-kochfelder', 'einbauherdsets', 'einbau-induktionsherd', 'elektroherde', 'glaskeramik-herd', 'glaskeramik-kochfelder', 'induktionsherde', 'gas-kochfelder', 'gasherde', 'dunstabzugshauben'
];
const HOMEPAGE_GROSS_KUEHLEN_SLUGS = [
  'kuehlen-gefrieren', 'kuehlschraenke', 'kuehl-gefrierkombinationen', 'freistehende-kuehl-gefrierkombination', 'french-door-kuehlschraenke', 'side-by-side-kuehlgefrierkombinationen', 'kuehlschraenke-mit-eiswuerfelspender', 'kuehlschrank-mit-gefrierfach', 'gefrierschraenke-freistehend'
];
const HOMEPAGE_GROSS_KLIMA_SLUGS = [
  'heizen-klima', 'luftentfeuchter', 'mobile-klimaanlagen-klimageraete', 'split-klimaanlagen'
];

const HOMEPAGE_KLEIN_KAFFEE_SLUGS = [
  'kaffeemaschinen', 'kaffeevollautomaten', 'kaffeevollautomat-mit-milchschlauch', 'kaffeevollautomat-mit-integriertem-milchbehaelter', 'kaffeevollautomat-ohne-milchloesung', 'kapselmaschinen', 'padmaschinen', 'espressokocher', 'glaskaffeemaschine', 'elektrische-kaffeemuehle'
];
const HOMEPAGE_KLEIN_SAUGEN_SLUGS = [
  'staubsauger-reiniger', 'roboter-staubsauger', 'putzroboter', 'staubsauger-kabellos'
];
const HOMEPAGE_KLEIN_KUECHE_SLUGS = [
  'kuechenmaschinen'
];
const HOMEPAGE_KLEIN_MIKRO_SLUGS = [
  'mikrowellen', 'mikrowellen-mit-grill', 'einbau-mikrowellen', 'mikrowellen-freistehend', 'mikrowellen-mit-dampfgarfunktion', 'mikrowellen-mit-heissluft'
];

const HOMEPAGE_GAMING_PS_SLUGS = [
  'playstation', 'playstation-5-konsolen', 'playstation-4-konsolen', 'ps5-zubehoer', 'ps4-zubehoer', 'playstation-5-spiele'
];
const HOMEPAGE_GAMING_NINTENDO_SLUGS = [
  'nintendo', 'nintendo-switch-konsolen', 'nintendo-switch-spiele'
];
const HOMEPAGE_GAMING_XBOX_SLUGS = [
  'microsoft-xbox', 'xbox-zubehoer'
];
const HOMEPAGE_GAMING_ACCESSORIES_SLUGS = [
  'pc-gaming-zubehoer', 'vr-brillen', 'kopfhoerer'
];

// Helper to format raw product for homepage cards
function formatCardProduct(p: any) {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    images: Array.isArray(p.images) ? p.images.slice(0, 2) : [],
    discountLabel: p.discountLabel || (p.compareAtPrice && p.compareAtPrice > p.price ? `-${Math.round(((p.compareAtPrice - p.price) / p.compareAtPrice) * 100)}%` : null),
    categorySlug: p.categories[0]?.slug || '',
    categoryName: p.categories[0]?.name || '',
    categories: p.categories.map((c: any) => ({ name: c.name, slug: c.slug || '' })),
    allCategories: p.categories.map((c: any) => `${c.name} ${c.slug}`).join(' ')
  };
}

// High-performance cached homepage products feed: balanced across all 3 key departments
export const getCachedHomepageProducts = unstable_cache(
  async () => {
    const [
      // Großgeräte cluster (10 per category)
      grossWasch, grossSpuel, grossKoch, grossKuehl, grossKlima,
      // Kleingeräte cluster (12 per category)
      kleinKaffee, kleinSaugen, kleinKueche, kleinMikro,
      // Gaming cluster (10-12 per category)
      gamingPs, gamingNintendo, gamingXbox, gamingAccessories
    ] = await Promise.all([
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GROSS_WASCHEN_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GROSS_GESCHIRR_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GROSS_KOCHEN_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GROSS_KUEHLEN_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GROSS_KLIMA_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_KLEIN_KAFFEE_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_KLEIN_SAUGEN_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_KLEIN_KUECHE_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_KLEIN_MIKRO_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GAMING_PS_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GAMING_NINTENDO_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GAMING_XBOX_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 10
      }),
      prisma.product.findMany({
        where: { isDeleted: false, categories: { some: { slug: { in: HOMEPAGE_GAMING_ACCESSORIES_SLUGS } } } },
        select: PRODUCT_CARD_SELECT, orderBy: { createdAt: 'desc' }, take: 12
      }),
    ]);

    // Format section products
    const grossProducts = [
      ...grossWasch, ...grossSpuel, ...grossKoch, ...grossKuehl, ...grossKlima
    ].map(formatCardProduct);

    const kleinProducts = [
      ...kleinKaffee, ...kleinSaugen, ...kleinKueche, ...kleinMikro
    ].map(formatCardProduct);

    const gamingProducts = [
      ...gamingPs, ...gamingNintendo, ...gamingXbox, ...gamingAccessories
    ].map(formatCardProduct);

    // Combined unique products list for generic components (Hero showcase, BestDeals, etc.)
    const prodsMap = new Map<string, ReturnType<typeof formatCardProduct>>();
    for (const p of [...grossProducts, ...kleinProducts, ...gamingProducts]) {
      if (!prodsMap.has(p.id)) {
        prodsMap.set(p.id, p);
      }
    }
    const formattedProducts = Array.from(prodsMap.values());

    const promoProducts = formattedProducts.filter(p =>
      (p.compareAtPrice && p.compareAtPrice > p.price) ||
      (p.discountLabel && p.discountLabel.trim() !== '')
    );

    return { formattedProducts, promoProducts, grossProducts, kleinProducts, gamingProducts };
  },
  ['homepage-products-feed'],
  { tags: ['products'], revalidate: 86400 }
);

// High-performance cached shop filter metadata (categories count, price range, brands count, card style)
export const getCachedShopFilterMetadata = unstable_cache(
  async () => {
    const [allCategories, priceAgg, allBrands, settingsDb] = await Promise.all([
      prisma.category.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          parentId: true,
          _count: {
            select: { products: { where: { isDeleted: false } } }
          }
        },
        orderBy: { name: 'asc' }
      }),
      prisma.product.aggregate({
        where: { isDeleted: false },
        _min: { price: true },
        _max: { price: true }
      }),
      prisma.brand.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          _count: {
            select: { products: { where: { isDeleted: false } } }
          }
        },
        orderBy: { name: 'asc' }
      }),
      prisma.setting.findMany({
        where: { key: { in: ['SHOP_CARD_STYLE', 'SHOP_CARD_BORDER_COLOR'] } }
      })
    ]);

    const globalMinPrice = Math.floor(priceAgg._min?.price || 0);
    const globalMaxPrice = Math.ceil(priceAgg._max?.price || 1000);

    const settingsMap = settingsDb.reduce((acc, s) => ({ ...acc, [s.key]: s.value }), {} as Record<string, string>);
    const cardStyle = (settingsMap.SHOP_CARD_STYLE as 'design1' | 'design2') || 'design2';
    const borderColor = settingsMap.SHOP_CARD_BORDER_COLOR || '';

    return {
      allCategories,
      globalMinPrice,
      globalMaxPrice,
      allBrands,
      cardStyle,
      borderColor
    };
  },
  ['shop-filter-metadata'],
  { tags: ['products', 'categories', 'brands', 'settings'], revalidate: 86400 }
);

// Caching for public blog article previews (excludes heavy content field)
export const getCachedArticles = unstable_cache(
  async (limit: number = 20) => {
    return prisma.article.findMany({
      where: { isPublished: true },
      select: ARTICLE_CARD_SELECT,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  },
  ['public-articles-list'],
  { tags: ['articles'], revalidate: 86400 }
);

// Caching for active shipping zones & methods (used on /checkout and /cart)
export const getCachedShippingZones = unstable_cache(
  async () => {
    const zones = await prisma.shippingZone.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        methods: {
          where: { isActive: true },
          select: {
            id: true,
            type: true,
            rate: true,
            minOrderAmount: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });

    // Put Deutschland first in the list for convenience
    return [...zones].sort((a, b) => {
      const aIsDe = a.name.trim().toLowerCase() === 'deutschland' ? 0 : 1;
      const bIsDe = b.name.trim().toLowerCase() === 'deutschland' ? 0 : 1;
      if (aIsDe !== bIsDe) return aIsDe - bIsDe;
      return a.name.localeCompare(b.name);
    });
  },
  ['active-shipping-zones'],
  { tags: ['shipping'], revalidate: 86400 }
);

// Caching for optional appliance service products (installation + old appliance pickup)
export const getCachedServiceProducts = unstable_cache(
  async (): Promise<ServiceAddonProduct[]> => {
    const dbServices = await prisma.product.findMany({
      where: {
        slug: { in: [...SERVICE_PRODUCT_SLUGS] },
        isDeleted: false,
      },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        images: true,
      },
    });

    // Always order Installation first, then Old-Appliance Pickup
    const orderMap: Record<string, number> = {
      [INSTALL_SERVICE_SLUG]: 0,
      [DISPOSAL_SERVICE_SLUG]: 1,
    };

    return dbServices
      .sort((a, b) => (orderMap[a.slug] ?? 99) - (orderMap[b.slug] ?? 99))
      .map((s) => {
        const meta = getServiceDisplayMeta(s.slug);
        return {
          id: s.id,
          title: s.title,
          slug: s.slug,
          price: s.price,
          image: s.images?.[0] || '',
          subtitle: meta.subtitle,
          badge: s.price === 0 ? (meta.badge || 'KOSTENLOS') : undefined,
        };
      });
  },
  ['appliance-service-addons'],
  { tags: ['products'], revalidate: 86400 }
);
