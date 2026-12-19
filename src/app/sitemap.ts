import { MetadataRoute } from 'next';
import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';

import { getContactSettings } from '@/actions/contactSettings';

import { SITE_URL } from '@/lib/site';
import { getCategoryCanonicalPath } from '@/lib/categories';

export const revalidate = 86400;

const getCachedSitemapEntries = unstable_cache(
  async (): Promise<MetadataRoute.Sitemap> => {
    const baseUrl = SITE_URL;
    const contactSettings = await getContactSettings();

    // 1. Pages statiques
    const staticPages = [
      {
        url: `${baseUrl}`,
        lastModified: new Date(),
        changeFrequency: 'daily' as const,
        priority: 1.0,
      },
      {
        url: `${baseUrl}/shop`,
        lastModified: new Date(),
        changeFrequency: 'daily' as const,
        priority: 0.9,
      },
      {
        url: `${baseUrl}/blog`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      },
      {
        url: `${baseUrl}/${contactSettings.slug}`,
        lastModified: new Date(),
        changeFrequency: 'monthly' as const,
        priority: 0.5,
      },
      {
        url: `${baseUrl}/sale`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      },
      {
        url: `${baseUrl}/new`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      },
      {
        url: `${baseUrl}/hot`,
        lastModified: new Date(),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      }
    ];

    const [products, articles, categories, pages] = await Promise.all([
      prisma.product.findMany({
        where: { isDeleted: false },
        select: { slug: true, updatedAt: true },
      }),
      prisma.article.findMany({
        where: { isPublished: true },
        select: { slug: true, updatedAt: true },
      }),
      prisma.category.findMany({
        select: { id: true, name: true, slug: true, parentId: true },
      }),
      prisma.page.findMany({
        select: { slug: true, updatedAt: true },
      }),
    ]);

    const productPages = products.map((product) => ({
      url: `${baseUrl}/produkt/${product.slug}`,
      lastModified: product.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    }));

    const articlePages = articles.map((article) => ({
      url: `${baseUrl}/blog/${article.slug}`,
      lastModified: article.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    }));

    const categoryPages = await Promise.all(
      categories
        .filter(c => c.slug)
        .map(async (category) => ({
          url: `${baseUrl}${await getCategoryCanonicalPath(category as any, categories as any)}`,
          lastModified: new Date(),
          changeFrequency: 'weekly' as const,
          priority: 0.6,
        }))
    );

    const cmsPages = pages.map((page) => ({
      url: `${baseUrl}/${page.slug}`,
      lastModified: page.updatedAt,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    }));

    return [...staticPages, ...productPages, ...articlePages, ...categoryPages, ...cmsPages];
  },
  ['public-sitemap-xml'],
  { tags: ['products', 'categories', 'articles', 'settings'], revalidate: 86400 }
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return getCachedSitemapEntries();
}
