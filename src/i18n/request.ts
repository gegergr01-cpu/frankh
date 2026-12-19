import { getRequestConfig } from 'next-intl/server';
import { getCachedSettings } from '@/lib/cache';

export async function loadMessagesForLocale(locale: string) {
  if (locale === 'pt') {
    return (await import('../../messages/pt.json')).default;
  } else if (locale === 'fr') {
    return (await import('../../messages/fr.json')).default;
  } else if (locale === 'es') {
    return (await import('../../messages/es.json')).default;
  } else if (locale === 'en') {
    return (await import('../../messages/en.json')).default;
  }
  return (await import('../../messages/de.json')).default;
}

export default getRequestConfig(async () => {
  // Fetch language settings from 24-hour cached settings (avoids uncached DB queries on every page)
  let activeLanguage = 'de';
  let translationScope = 'all'; // 'frontend_only', 'admin_only', 'all'

  try {
    const settings = await getCachedSettings();
    if (settings.active_language) activeLanguage = settings.active_language;
    if (settings.translation_scope) translationScope = settings.translation_scope;
  } catch (error) {
    console.error('Failed to fetch cached i18n settings', error);
  }

  // IMPORTANT: Never call headers() or cookies() here!
  // Reading request headers inside RootLayout's i18n config forces EVERY public page
  // (homepage, 1,600+ product pages, CMS pages, blog) out of Vercel ISR / Edge Cache.
  // Admin-specific locale overrides (when translation_scope !== 'all') are handled in src/app/admin/layout.tsx.
  const locale = translationScope === 'admin_only' ? 'de' : (activeLanguage || 'de');
  const messages = await loadMessagesForLocale(locale);

  return {
    locale,
    messages,
  };
});
