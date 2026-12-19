import prisma from '@/lib/prisma';
import { unstable_cache } from 'next/cache';
import ProductCard from '@/components/shop/ProductCard';
import ShopFilters from '@/components/shop/ShopFilters';
import ShopSort from '@/components/shop/ShopSort';
import ShopPagination from '@/components/shop/ShopPagination';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { getCachedShopFilterMetadata } from '@/lib/cache';
import { getCachedAllCategories } from '@/lib/categories';

const storeName = process.env.NEXT_PUBLIC_STORE_NAME || "FRANK HAUSGERÄTE";

const isUuid = (str: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const params = await searchParams;
  const storeName = process.env.NEXT_PUBLIC_STORE_NAME || "FRANK HAUSGERÄTE";

  // Extract category
  const categoryParams = params.category;
  const rawCategories = Array.isArray(categoryParams) ? categoryParams : categoryParams ? [categoryParams] : [];
  const categories = rawCategories.map(c => decodeURIComponent(c));

  if (categories.length === 1) {
    const rawCat = categories[0];
    const allCats = await getCachedAllCategories();
    const category = allCats.find(
      (c) => c.slug === rawCat || (isUuid(rawCat) && c.id === rawCat)
    );

    if (category) {
      return {
        title: category.metaTitle ? category.metaTitle : `${category.name} | ${storeName}`,
        description: category.metaDescription || `Kaufen Sie ${category.name} günstig online bei ${storeName}.`,
        alternates: {
          canonical: `/shop?category=${category.slug}`,
        },
      };
    }
  }

  return {
    title: `Shop | ${storeName}`,
    description: 'Entdecken Sie unser großes Sortiment an Kaminöfen, Pelletöfen, Brennholz und Holzbriketts.',
    alternates: {
      canonical: '/shop',
    },
  };
}

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const params = await searchParams;
  const t = await getTranslations('Shop');

  // Extract query params
  const categoryParams = params.category;
  const rawCategories = Array.isArray(categoryParams) ? categoryParams : categoryParams ? [categoryParams] : [];
  const categories = rawCategories.map(c => decodeURIComponent(c));

  const brandParams = params.brand;
  const rawBrands = Array.isArray(brandParams) ? brandParams : brandParams ? [brandParams] : [];
  const brandsFilter = rawBrands.map(b => decodeURIComponent(b));

  const minPrice = params.minPrice ? parseFloat(params.minPrice as string) : undefined;
  const maxPrice = params.maxPrice ? parseFloat(params.maxPrice as string) : undefined;

  const ratingParams = params.rating;
  const ratings = Array.isArray(ratingParams) ? ratingParams.map(Number) : ratingParams ? [Number(ratingParams)] : [];

  const sort = (params.sort as string) || 'newest';
  const rawPage = params.page ? parseInt(params.page as string, 10) : 1;
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(rawPage, 200)) : 1;
  const limit = 12;

  // High-performance cached shop filter metadata (categories with counts, price min/max, brands with counts, card style)
  const {
    allCategories,
    globalMinPrice,
    globalMaxPrice,
    allBrands,
    cardStyle,
    borderColor
  } = await getCachedShopFilterMetadata();

  // Normalize filter keys for high-hit-rate unstable_cache (prevents bots/crawlers from hitting Neon on every page)
  const normCategories = [...categories].slice(0, 10).sort();
  const normBrands = [...brandsFilter].slice(0, 10).sort();
  const normMinPrice = minPrice !== undefined && !isNaN(minPrice) ? Math.floor(minPrice) : null;
  const normMaxPrice = maxPrice !== undefined && !isNaN(maxPrice) ? Math.ceil(maxPrice) : null;
  const normRatings = [...ratings].filter((r) => Number.isFinite(r) && r >= 0 && r <= 5).sort((a, b) => a - b);
  const normSort = sort === 'price_asc' || sort === 'price_desc' ? sort : 'newest';

  const startIndex = (page - 1) * limit;

  // Selected card fields only — strictly excludes massive HTML descriptions, variations and attributes
  const productCardSelect = {
    id: true,
    title: true,
    slug: true,
    price: true,
    compareAtPrice: true,
    images: true,
    discountLabel: true,
    isBestSeller: true,
    categories: { select: { name: true, slug: true } },
    reviews: { select: { rating: true } }
  };

  const cacheKey = JSON.stringify({
    c: normCategories,
    b: normBrands,
    min: normMinPrice,
    max: normMaxPrice,
    r: normRatings,
    s: normSort,
    p: page,
  });

  const { totalResults, paginatedProducts } = await unstable_cache(
    async () => {
      const where: any = { isDeleted: false };

      if (normCategories.length > 0) {
        const catUuids = normCategories.filter(isUuid);
        const catSlugs = normCategories.filter(s => !isUuid(s));
        const catConditions: any[] = [];
        if (catSlugs.length > 0) catConditions.push({ slug: { in: catSlugs } });
        if (catUuids.length > 0) catConditions.push({ id: { in: catUuids } });

        if (catConditions.length > 0) {
          where.categories = {
            some: {
              OR: catConditions
            }
          };
        }
      }

      if (normBrands.length > 0) {
        const brandUuids = normBrands.filter(isUuid);
        const brandSlugs = normBrands.filter(s => !isUuid(s));
        const brandConditions: any[] = [];
        if (brandSlugs.length > 0) {
          brandConditions.push({ slug: { in: brandSlugs } });
          brandConditions.push({ name: { in: brandSlugs } });
        }
        if (brandUuids.length > 0) {
          brandConditions.push({ id: { in: brandUuids } });
        }

        if (brandConditions.length > 0) {
          where.brand = {
            OR: brandConditions
          };
        }
      }

      if (normMinPrice !== null || normMaxPrice !== null) {
        where.price = {};
        if (normMinPrice !== null) where.price.gte = normMinPrice;
        if (normMaxPrice !== null) where.price.lte = normMaxPrice;
      }

      let orderBy: any = { createdAt: 'desc' };
      if (normSort === 'price_asc') orderBy = { price: 'asc' };
      if (normSort === 'price_desc') orderBy = { price: 'desc' };

      const trimImages = (items: any[]) =>
        items.map((p) => ({
          ...p,
          images: Array.isArray(p.images) ? p.images.slice(0, 2) : [],
        }));

      if (normRatings.length > 0) {
        // Bounded fetch (max 250 rows) so rating filters can never dump the full catalog over egress
        const products = await prisma.product.findMany({
          where,
          select: productCardSelect,
          orderBy,
          take: 250,
        });

        const filtered = products.filter(p => {
          const avg = p.reviews.length > 0
            ? p.reviews.reduce((acc, curr) => acc + curr.rating, 0) / p.reviews.length
            : 0;
          const roundedAvg = Math.round(avg);
          return normRatings.includes(roundedAvg) || (normRatings.includes(0) && p.reviews.length === 0);
        });

        return {
          totalResults: filtered.length,
          paginatedProducts: trimImages(filtered.slice(startIndex, startIndex + limit)),
        };
      }

      const [count, items] = await Promise.all([
        prisma.product.count({ where }),
        prisma.product.findMany({
          where,
          select: productCardSelect,
          orderBy,
          skip: startIndex,
          take: limit
        })
      ]);

      return {
        totalResults: count,
        paginatedProducts: trimImages(items),
      };
    },
    ['shop-catalog-page', cacheKey],
    { tags: ['products', 'categories', 'brands'], revalidate: 86400 }
  )();

  const totalPages = Math.ceil(totalResults / limit);
  const endIndex = Math.min(startIndex + limit, totalResults);

  const currentRange = `${totalResults > 0 ? startIndex + 1 : 0}-${endIndex}`;

  const validCategories = allCategories
    .filter(c => c.slug !== null)
    .map(c => ({
      id: c.id,
      name: c.name,
      slug: c.slug as string,
      _count: c._count
    }));

  const validBrands = allBrands
    .map(b => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      _count: b._count
    }));

  const view = (params.view as 'grid' | 'list') || 'grid';

  let pageTitle = t('title');
  if (categories.length === 1) {
    const rawCat = categories[0];
    const selectedCategory = allCategories.find(c => c.slug === rawCat || (isUuid(rawCat) && c.id === rawCat));
    if (selectedCategory) {
      pageTitle = selectedCategory.name;
    }
  }

  return (
    <div className="bg-white min-h-screen font-sans">
      {/* Breadcrumb */}
      <div className="bg-gray-50 py-4 px-4 sm:px-8 border-b border-gray-200">
        <div className="max-w-7xl mx-auto text-sm text-gray-500">
          <Link href="/" className="hover:text-orange-600">{t('home')}</Link>
          <span className="mx-2">/</span>
          <span className="text-gray-900 font-medium">{pageTitle}</span>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10">
        <h1 className="text-3xl font-extrabold text-gray-900 mb-8">{pageTitle}</h1>
        <div className="flex flex-col lg:flex-row gap-8">

          {/* Left Sidebar (Filters) */}
          <aside className="w-full lg:w-1/4 flex-shrink-0">
            <ShopFilters categories={validCategories} brands={validBrands} globalMinPrice={globalMinPrice} globalMaxPrice={globalMaxPrice} />
          </aside>

          {/* Main Content (Products) */}
          <section className="w-full lg:w-3/4">

            <ShopSort totalResults={totalResults} currentRange={currentRange} />

            {paginatedProducts.length > 0 ? (
              <div className={view === 'grid' ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6" : "flex flex-col gap-6"}>
                {paginatedProducts.map(product => (
                  <ProductCard key={product.id} product={product} view={view} cardStyle={cardStyle} borderColor={borderColor} />
                ))}
              </div>
            ) : (
              <div className="text-center py-20 bg-gray-50 rounded-lg border border-gray-100">
                <div className="text-6xl mb-4">🔍</div>
                <h3 className="text-xl font-bold text-gray-900 mb-2">{t('no_products_found')}</h3>
                <p className="text-gray-500">{t('try_modifying_filters')}</p>
              </div>
            )}

            <ShopPagination totalPages={totalPages} currentPage={page} />

          </section>
        </div>
      </div>
    </div>
  );
}
