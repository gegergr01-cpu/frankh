import Link from 'next/link';
import prisma from '@/lib/prisma';
import { getTranslations, getLocale } from 'next-intl/server';
import { getSettings } from '@/actions/settings';
import { formatPriceNumber, defaultCurrencyOptions } from '@/lib/formatPrice';
import { formatOrderNumber, replaceOrderIdPlaceholder } from '@/lib/orderNumber';
import {
  buildPayPalDirectPaymentUrl,
  DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL,
  DEFAULT_PAYPAL_DIRECT_MODAL_INFO,
  DEFAULT_PAYPAL_DIRECT_MODAL_TITLE,
} from '@/lib/paypal';

export const dynamic = 'force-dynamic';

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const resolvedParams = await searchParams;
  const orderId = resolvedParams.orderId as string;
  const t = await getTranslations('Checkout');
  const tCart = await getTranslations('Cart');
  const locale = await getLocale();
  const settings = await getSettings();

  if (!orderId) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h1 className="text-3xl font-bold text-gray-900 mb-4">{t('order_not_found')}</h1>
        <Link href="/shop" className="inline-block bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-8 rounded transition-colors">
          {tCart('back_to_shop')}
        </Link>
      </div>
    );
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { orderItems: { include: { product: true } } }
  });

  if (!order) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center">
        <h1 className="text-3xl font-bold text-gray-900 mb-4">{t('order_not_found')}</h1>
        <Link href="/shop" className="inline-block bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-8 rounded transition-colors">
          {tCart('back_to_shop')}
        </Link>
      </div>
    );
  }

  let metadata: any = null;
  if (order.destinationAddress) {
    try {
      metadata = JSON.parse(order.destinationAddress);
    } catch (e) { }
  }

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
  };

  const currencyOptions = {
    currencySymbol: settings.currencySymbol || defaultCurrencyOptions.currencySymbol,
    currencyPosition: (settings.currencyPosition as any) || defaultCurrencyOptions.currencyPosition,
    thousandSeparator: settings.thousandSeparator !== undefined ? settings.thousandSeparator : defaultCurrencyOptions.thousandSeparator,
    decimalSeparator: settings.decimalSeparator || defaultCurrencyOptions.decimalSeparator,
    taxIncludedInPrice: settings.TAX_INCLUDED_IN_PRICE === 'true',
    defaultVatRate: Number(settings.DEFAULT_VAT_RATE) || 20,
  };

  const formatPrice = (price: number) => {
    return formatPriceNumber(price, currencyOptions);
  };

  const getPaymentMethodLabel = (method: string) => {
    switch (method) {
      case 'BANK_TRANSFER': return t('bank_transfer');
      case 'STRIPE': return t('credit_card');
      case 'PAYPAL': return t('paypal');
      default: return method;
    }
  };

  const addressToShow = metadata?.shipping || metadata?.billing;
  const shortOrderId = formatOrderNumber(order.id);
  const fullName = [addressToShow?.firstName, addressToShow?.lastName].filter(Boolean).join(' ').trim();
  const streetLine = [addressToShow?.address1, addressToShow?.address].filter(Boolean)[0] || '';
  const postalCityLine = [addressToShow?.postalCode || addressToShow?.zipCode, addressToShow?.city].filter(Boolean).join(' ').trim();
  const phoneDisplay = String(addressToShow?.phone || metadata?.billing?.phone || '').trim();
  const emailDisplay = String(metadata?.billing?.email || addressToShow?.email || '').trim();
  const companyDisplay = String(addressToShow?.company || metadata?.billing?.company || '').trim();
  const nifDisplay = String(metadata?.billing?.nif || metadata?.billing?.taxId || metadata?.nif || '').trim();
  const shippingCostNum = Number(metadata?.shippingCost) || 0;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="bg-gray-50 text-gray-700 p-4 rounded mb-8">
        {settings.ORDER_SUCCESS_MESSAGE || t('order_received_thanks')}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm font-medium text-gray-600 mb-8 border-b border-gray-200 pb-4">
        <div className="flex flex-col sm:block">
          <span className="text-gray-500">{t('order_number')}</span> <strong className="text-gray-900">#{shortOrderId}</strong>
        </div>
        <div className="flex flex-col sm:block">
          <span className="text-gray-500">{t('date')}</span> <strong className="text-gray-900">{formatDate(order.createdAt)}</strong>
        </div>
        <div className="flex flex-col sm:block">
          <span className="text-gray-500">{t('total')}</span> <strong className="text-gray-900">{formatPrice(order.total)}</strong>
        </div>
        <div className="flex flex-col sm:block">
          <span className="text-gray-500">{t('payment_method')}</span> <strong className="text-gray-900">{getPaymentMethodLabel(order.paymentMethod)}</strong>
        </div>
      </div>

      <h2 className="text-2xl font-bold text-gray-900 mb-6">{t('order_details')}</h2>

      <div className="mb-10">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse border border-gray-200">
            <thead>
              <tr className="bg-white">
                <th className="p-4 border border-gray-200 font-bold text-gray-900">{t('product')}</th>
                <th className="p-4 border border-gray-200 font-bold text-gray-900 w-1/3">{t('total')}</th>
              </tr>
            </thead>
            <tbody>
              {order.orderItems.map((item) => (
                <tr key={item.id} className="bg-white">
                  <td className="p-4 border border-gray-200 text-gray-700">
                    <span className="text-orange-700 font-medium">{item.product.title}</span> <strong className="text-gray-900 ml-1">× {item.quantity}</strong>
                  </td>
                  <td className="p-4 border border-gray-200 text-gray-900 font-medium">
                    {formatPrice(item.price * item.quantity)}
                  </td>
                </tr>
              ))}
              <tr className="bg-white">
                <td className="p-4 border border-gray-200 font-bold text-gray-900 text-right">{t('subtotal_colon')}</td>
                <td className="p-4 border border-gray-200 font-bold text-gray-900">{formatPrice(metadata?.subTotal || order.orderItems.reduce((acc, item) => acc + (item.price * item.quantity), 0))}</td>
              </tr>
              <tr className="bg-white">
                <td className="p-4 border border-gray-200 font-bold text-gray-900 text-right">{t('shipping_colon')}</td>
                <td className="p-4 border border-gray-200 text-gray-900">
                  {shippingCostNum === 0 ? (
                    <span className="font-bold">Kostenlos</span>
                  ) : (
                    <>
                      <span className="font-bold">{formatPrice(shippingCostNum)}</span>{' '}
                      {metadata?.shippingMethodName && (
                        <span className="text-sm text-gray-500 block sm:inline">{t('via')} {metadata.shippingMethodName}</span>
                      )}
                    </>
                  )}
                </td>
              </tr>
              <tr className="bg-white">
                <td className="p-4 border border-gray-200 font-bold text-gray-900 text-right">{t('total_colon')}</td>
                <td className="p-4 border border-gray-200 font-bold text-orange-700 text-lg">{formatPrice(order.total)}</td>
              </tr>
              <tr className="bg-white">
                <td className="p-4 border border-gray-200 font-bold text-gray-900 text-right">{t('payment_method_colon')}</td>
                <td className="p-4 border border-gray-200 text-gray-900">{getPaymentMethodLabel(order.paymentMethod)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Mobile View */}
        <div className="md:hidden space-y-4">
          <div className="border border-gray-200 rounded-lg bg-white overflow-hidden">
            <div className="bg-gray-50 p-4 font-bold text-gray-900 border-b border-gray-200">
              {t('products')}
            </div>
            {order.orderItems.map((item) => (
              <div key={item.id} className="p-4 border-b border-gray-200 flex justify-between gap-4">
                <div className="flex-1">
                  <span className="text-orange-700 font-medium line-clamp-2">{item.product.title}</span>
                  <strong className="text-gray-900 block mt-1">× {item.quantity}</strong>
                </div>
                <div className="font-medium text-gray-900">
                  {formatPrice(item.price * item.quantity)}
                </div>
              </div>
            ))}

            <div className="p-4 space-y-3 bg-gray-50">
              <div className="flex justify-between items-center text-sm">
                <span className="font-bold text-gray-900">{t('subtotal_colon')}</span>
                <span className="font-bold text-gray-900">{formatPrice(metadata?.subTotal || order.orderItems.reduce((acc, item) => acc + (item.price * item.quantity), 0))}</span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="font-bold text-gray-900">{t('shipping_colon')}</span>
                <div className="text-right">
                  {shippingCostNum === 0 ? (
                    <span className="font-bold">Kostenlos</span>
                  ) : (
                    <>
                      <span className="font-bold">{formatPrice(shippingCostNum)}</span>
                      {metadata?.shippingMethodName && (
                        <span className="text-xs text-gray-500 block">{t('via')} {metadata.shippingMethodName}</span>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="flex justify-between items-center pt-3 border-t border-gray-200">
                <span className="font-bold text-gray-900">{t('total_colon')}</span>
                <span className="font-bold text-orange-700 text-lg">{formatPrice(order.total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-gray-200 rounded">
        <h2 className="text-xl font-bold text-gray-900 p-6 border-b border-gray-200">
          {metadata?.shipping ? t('shipping_address') : t('billing_address')}
        </h2>
        <div className="p-6 text-gray-700 space-y-1 text-sm leading-relaxed">
          {addressToShow ? (
            <>
              {companyDisplay && (
                <p className="font-semibold text-gray-900">
                  {companyDisplay}
                </p>
              )}
              {nifDisplay && (
                <p className="text-xs font-mono bg-stone-100 text-stone-700 px-2 py-0.5 rounded inline-block mb-1">
                  USt-IdNr. / Steuer-Nr.: {nifDisplay}
                </p>
              )}
              {fullName && <p className="font-medium text-gray-900">{fullName}</p>}
              {streetLine && <p>{streetLine}</p>}
              {addressToShow.address2 && <p>{addressToShow.address2}</p>}
              {postalCityLine && <p>{postalCityLine}</p>}
              {addressToShow.country && <p>{addressToShow.country}</p>}

              {phoneDisplay && (
                <div className="pt-3 mt-2 flex items-center gap-2">
                  <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                  <span>{phoneDisplay}</span>
                </div>
              )}

              {emailDisplay && (
                <div className="flex items-center gap-2 mt-1">
                  <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                  <span>{emailDisplay}</span>
                </div>
              )}
            </>
          ) : (
            <p className="text-gray-500 italic">{t('address_details_unavailable')}</p>
          )}
        </div>
      </div>

      {order.paymentMethod === 'BANK_TRANSFER' && (
        (() => {
          const emailTitle = settings.BANK_TRANSFER_EMAIL_TITLE || 'Angaben zur Banküberweisung (Vorkasse)';
          const rawIntro = settings.BANK_TRANSFER_EMAIL_INTRO || 'Bitte überweisen Sie den Gesamtbetrag auf das unten angegebene Bankkonto. Bitte geben Sie unbedingt Ihre Bestellnummer #{orderId} als Verwendungszweck an.';
          const renderedIntro = replaceOrderIdPlaceholder(rawIntro, order.id)
            .replace(/\{total\}/g, formatPrice(order.total));
          const rawReference = settings.BANK_TRANSFER_REFERENCE_PREFIX || 'Bestellnummer #{orderId}';
          const renderedReference = replaceOrderIdPlaceholder(rawReference, order.id)
            .replace(/\{total\}/g, formatPrice(order.total));
          const outroText = settings.BANK_TRANSFER_EMAIL_OUTRO || settings.BANK_TRANSFER_INSTRUCTIONS || 'Nach Eingang Ihrer Überweisung wird Ihre Bestellung umgehend vorbereitet und an Sie versendet.';
          const renderedOutro = replaceOrderIdPlaceholder(outroText, order.id)
            .replace(/\{total\}/g, formatPrice(order.total));

          return (
            <div className="mt-8 rounded-lg p-6 border border-[#fed7aa] bg-[#fff7ed] text-[#1e293b] shadow-sm">
              <h3 className="text-lg font-bold text-[#c2410c] mb-3 flex items-center gap-2">
                <span>💳</span> {emailTitle}
              </h3>
              <p className="text-sm text-[#431407] mb-4 leading-relaxed whitespace-pre-line">
                {renderedIntro}
              </p>
              <div className="bg-white/95 rounded-md p-4 border border-[#fed7aa]/60 text-sm text-[#1e293b] space-y-2 mb-4">
                {settings.BANK_TRANSFER_ACCOUNT_HOLDER && (
                  <div className="flex flex-col sm:flex-row sm:justify-between py-1 border-b border-orange-50">
                    <span className="text-[#7c2d12] font-medium">{t('account_holder')}:</span>
                    <strong className="text-slate-900">{settings.BANK_TRANSFER_ACCOUNT_HOLDER}</strong>
                  </div>
                )}
                {settings.BANK_TRANSFER_IBAN && (
                  <div className="flex flex-col sm:flex-row sm:justify-between py-1 border-b border-orange-50 font-mono">
                    <span className="text-[#7c2d12] font-medium font-sans">{t('iban')}:</span>
                    <strong className="text-slate-900 tracking-wider">{settings.BANK_TRANSFER_IBAN}</strong>
                  </div>
                )}
                {settings.BANK_TRANSFER_BIC && (
                  <div className="flex flex-col sm:flex-row sm:justify-between py-1 border-b border-orange-50 font-mono">
                    <span className="text-[#7c2d12] font-medium font-sans">{t('bic')}:</span>
                    <strong className="text-slate-900 tracking-wider">{settings.BANK_TRANSFER_BIC}</strong>
                  </div>
                )}
                {settings.BANK_TRANSFER_BANK_NAME && (
                  <div className="flex flex-col sm:flex-row sm:justify-between py-1 border-b border-orange-50">
                    <span className="text-[#7c2d12] font-medium">{t('bank')}:</span>
                    <strong className="text-slate-900">{settings.BANK_TRANSFER_BANK_NAME}</strong>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row sm:justify-between py-1">
                  <span className="text-[#7c2d12] font-medium">Verwendungszweck:</span>
                  <strong className="text-[#c2410c] font-bold">{renderedReference}</strong>
                </div>
              </div>
              {renderedOutro && (
                <p className="text-xs text-[#9a3412] leading-relaxed italic">
                  {renderedOutro}
                </p>
              )}
            </div>
          );
        })()
      )}

      {order.paymentMethod === 'PAYPAL' &&
        order.status === 'PENDING' &&
        (metadata?.paypalDirectMode || settings.PAYPAL_MODE === 'DIRECT_LINK') &&
        (() => {
          const directUrl = buildPayPalDirectPaymentUrl(
            settings.PAYPAL_DIRECT_LINK,
            order.total,
            settings.currency || 'EUR',
            settings.PAYPAL_DIRECT_APPEND_AMOUNT !== 'false'
          );
          if (!directUrl) return null;

          const modalTitle =
            (settings.PAYPAL_DIRECT_MODAL_TITLE || '').trim() || DEFAULT_PAYPAL_DIRECT_MODAL_TITLE;
          const rawInfo =
            (settings.PAYPAL_DIRECT_MODAL_INFO || '').trim() || DEFAULT_PAYPAL_DIRECT_MODAL_INFO;
          const renderedInfo = replaceOrderIdPlaceholder(rawInfo, order.id).replace(
            /\{total\}/g,
            formatPrice(order.total)
          );
          const buttonLabel =
            (settings.PAYPAL_DIRECT_BUTTON_LABEL || '').trim() ||
            DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL;

          return (
            <div className="mt-8 rounded-lg p-6 border border-blue-200 bg-blue-50/70 text-slate-800 shadow-sm space-y-4">
              <h3 className="text-lg font-bold text-[#003087] flex items-center gap-2">
                <span>💳</span> {modalTitle}
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {renderedInfo}
              </p>
              <div className="bg-white rounded-md p-4 border border-blue-100 text-sm space-y-2">
                <div className="flex flex-col sm:flex-row sm:justify-between py-1 border-b border-blue-50">
                  <span className="text-slate-600 font-medium">Verwendungszweck:</span>
                  <strong className="text-[#003087] font-mono">Bestellnummer #{shortOrderId}</strong>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between py-1">
                  <span className="text-slate-600 font-medium">Gesamtbetrag:</span>
                  <strong className="text-slate-900">{formatPrice(order.total)}</strong>
                </div>
              </div>
              <div>
                <a
                  href={directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 bg-[#0070ba] hover:bg-[#003087] text-white font-bold py-3 px-7 rounded-lg shadow-sm transition-colors"
                >
                  <span>{buttonLabel}</span>
                  <span>→</span>
                </a>
              </div>
            </div>
          );
        })()}

      <div className="mt-8 text-center">
        <Link href="/shop" className="inline-block bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-8 rounded transition-colors">
          {tCart('back_to_shop')}
        </Link>
      </div>
    </div>
  );
}
