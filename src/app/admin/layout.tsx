import { NextIntlClientProvider } from 'next-intl';
import { getCachedSettings } from '@/lib/cache';
import { loadMessagesForLocale } from '@/i18n/request';

export const dynamic = 'force-dynamic';

export default async function AdminRootLayout({ children }: { children: React.ReactNode }) {
  const settings = await getCachedSettings();
  const activeLanguage = settings.active_language || 'de';
  const translationScope = settings.translation_scope || 'all';

  const storefrontLocale = translationScope === 'admin_only' ? 'de' : activeLanguage;
  const adminLocale = translationScope === 'frontend_only' ? 'de' : activeLanguage;

  if (adminLocale !== storefrontLocale) {
    const adminMessages = await loadMessagesForLocale(adminLocale);
    return (
      <NextIntlClientProvider locale={adminLocale} messages={adminMessages}>
        {children}
      </NextIntlClientProvider>
    );
  }

  return <>{children}</>;
}
