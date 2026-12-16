'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCartStore } from '@/store/cartStore';
import Link from 'next/link';
import {
  processCheckout,
  validateCoupon,
  confirmStripePaymentIntent,
} from '@/actions/checkout';
import { useCurrency } from '@/components/CurrencyProvider';
import { useTranslations } from 'next-intl';
import {
  getDefaultShippingZone,
  getEligibleShippingMethods,
  isFreeShippingMethod,
} from '@/lib/shipping';
import {
  StripeCardFields,
  type StripeCardHandle,
} from '@/components/checkout/StripeCardFields';

interface CheckoutClientProps {
  settings: {
    ENABLE_STRIPE: string;
    ENABLE_PAYPAL: string;
    ENABLE_BANK_TRANSFER: string;
    BANK_TRANSFER_CHECKOUT_MESSAGE?: string;
    STRIPE_PUBLIC_KEY?: string;
  };
  zones: Array<{
    name: string;
    methods: Array<{
      id: string;
      type: string;
      rate: number;
      minOrderAmount?: number | null;
    }>;
  }>;
}

export default function CheckoutClient({ settings, zones }: CheckoutClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { items: cart, getTotalPrice, clearCart, coupon, setCoupon, customShipping } = useCartStore();
  const [isMounted, setIsMounted] = useState(false);
  const { formatPrice } = useCurrency();
  const t = useTranslations('Checkout');
  const tCountries = useTranslations('Countries');

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const cartTotal = getTotalPrice();
  
  // Calculate Discount
  let discountAmount = 0;
  if (coupon) {
    if (coupon.type === 'PERCENTAGE') {
      discountAmount = cartTotal * (coupon.value / 100);
    } else {
      discountAmount = coupon.value;
    }
  }

  const currentSubtotal = Math.max(0, cartTotal - discountAmount);
  const defaultZone = getDefaultShippingZone(zones);

  const [selectedCountry, setSelectedCountry] = useState(
    customShipping?.zoneName ? customShipping.zoneName : (defaultZone ? defaultZone.name : '')
  );
  const [shippingCountry, setShippingCountry] = useState(
    customShipping?.zoneName ? customShipping.zoneName : (defaultZone ? defaultZone.name : '')
  );
  const [shipToDifferentAddress, setShipToDifferentAddress] = useState(false);

  const effectiveShippingCountry = shipToDifferentAddress ? shippingCountry : selectedCountry;
  const activeZone = zones.find(z => z.name === effectiveShippingCountry);

  // Filter methods based on minOrderAmount AND hide standard shipping when free shipping is unlocked
  const activeMethods = getEligibleShippingMethods(activeZone?.methods || [], currentSubtotal);

  const [shippingMethodId, setShippingMethodId] = useState(() => {
    if (customShipping?.methodId && activeMethods.some(m => m.id === customShipping.methodId)) {
      return customShipping.methodId;
    }
    return activeMethods.length > 0 ? activeMethods[0].id : '';
  });

  useEffect(() => {
    if (customShipping?.zoneName && customShipping.zoneName !== selectedCountry) {
      setSelectedCountry(customShipping.zoneName);
    }

    const newActiveZone = zones.find(z => z.name === effectiveShippingCountry);
    const subtotal = Math.max(0, cartTotal - discountAmount);
    const newMethods = getEligibleShippingMethods(newActiveZone?.methods || [], subtotal);

    if (customShipping?.methodId && newMethods.some(m => m.id === customShipping.methodId)) {
      setShippingMethodId(customShipping.methodId);
      return;
    }

    if (newMethods.length > 0) {
      const isCurrentStillEligible = newMethods.some(m => m.id === shippingMethodId);
      if (!isCurrentStillEligible) {
        const freeShippingMethod = newMethods.find(m => isFreeShippingMethod(m));
        setShippingMethodId(freeShippingMethod ? freeShippingMethod.id : newMethods[0].id);
      }
    } else {
      setShippingMethodId('');
    }
  }, [effectiveShippingCountry, zones, customShipping, cartTotal, discountAmount, shippingMethodId, selectedCountry]);
  
  const enableBankTransfer = settings.ENABLE_BANK_TRANSFER !== 'false';
  const enableStripe = settings.ENABLE_STRIPE !== 'false';
  const enablePaypal = settings.ENABLE_PAYPAL !== 'false';
  const stripePublicKey = (settings.STRIPE_PUBLIC_KEY || '').trim();
  const hasInlineStripe = enableStripe && stripePublicKey.startsWith('pk_');
  const stripeCardRef = useRef<StripeCardHandle | null>(null);
  const [stripeCardError, setStripeCardError] = useState<string | null>(null);
  const [pendingStripeIntent, setPendingStripeIntent] = useState<{
    orderId: string;
    clientSecret: string;
    paymentIntentId: string;
    totalSnapshot: number;
  } | null>(null);
  
  const defaultPaymentMethod = enableBankTransfer ? 'BANK_TRANSFER' : enableStripe ? 'STRIPE' : enablePaypal ? 'PAYPAL' : '';
  const [paymentMethod, setPaymentMethod] = useState<string>(defaultPaymentMethod);

  const [isProcessing, setIsProcessing] = useState(false);
  const [showCouponInput, setShowCouponInput] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  // appliedCoupon state removed, using coupon from cartStore
  const [couponError, setCouponError] = useState('');

  const selectedMethod = activeMethods.find(m => m.id === shippingMethodId) || activeMethods[0];
  const effectiveShippingMethodId = selectedMethod ? selectedMethod.id : '';
  const shippingCost = selectedMethod ? selectedMethod.rate : 0;

  const finalTotal = Math.max(0, cartTotal - discountAmount) + shippingCost;

  const handleApplyCoupon = async () => {
    setCouponError('');
    if (!couponCode) return;
    
    const res = await validateCoupon(couponCode);
    if (res.error) {
      setCouponError(res.error);
      setCoupon(null);
    } else if (res.coupon) {
      setCoupon(res.coupon as any);
      setShowCouponInput(false);
    }
  };

  const [fallbackModal, setFallbackModal] = useState<{
    unavailableMethod: string;
    fallbackMethod: string;
  } | null>(null);

  const [directPaypalModal, setDirectPaypalModal] = useState<{
    orderId: string;
    orderNumber: string;
    url: string;
    total: number;
    formattedTotal: string;
    modalTitle: string;
    modalInfo: string;
    buttonLabel: string;
    successUrl: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'order' | 'amount' | null>(null);
  const [paypalLinkOpened, setPaypalLinkOpened] = useState(false);

  const copyText = (text: string, field: 'order' | 'amount') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    }
  };

  useEffect(() => {
    const errorParam = searchParams.get('error');
    const paymentStatus = searchParams.get('payment_status');
    const methodParam = searchParams.get('method');

    if (errorParam || paymentStatus === 'cancel' || paymentStatus === 'failed') {
      const unavailable = (methodParam?.toUpperCase() === 'STRIPE' || errorParam?.toLowerCase().includes('stripe'))
        ? 'STRIPE'
        : (methodParam?.toUpperCase() === 'PAYPAL' || errorParam?.toLowerCase().includes('paypal'))
        ? 'PAYPAL'
        : (paymentMethod || 'STRIPE');

      const fallback = enableBankTransfer ? 'BANK_TRANSFER' : '';
      if (fallback) {
        setFallbackModal({
          unavailableMethod: unavailable,
          fallbackMethod: fallback,
        });
      }
    }
  }, [searchParams, enableBankTransfer, paymentMethod]);

  const getPaymentMethodName = (method: string) => {
    if (method === 'BANK_TRANSFER') return t('direct_bank_transfer');
    if (method === 'STRIPE') return t('credit_card_stripe');
    if (method === 'PAYPAL') return t('paypal');
    return method;
  };

  const handleCheckout = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    
    if (!paymentMethod) {
      alert(t('select_payment'));
      return;
    }

    // Inline Stripe Elements flow: validate card fields before creating order
    if (paymentMethod === 'STRIPE' && hasInlineStripe) {
      setStripeCardError(null);
      const validationError = stripeCardRef.current?.validateComplete();
      if (validationError) {
        setStripeCardError(validationError);
        return;
      }
    }
    
    setIsProcessing(true);
    setFallbackModal(null);
    setStripeCardError(null);
    
    const formData = new FormData(e.currentTarget);
    if (coupon) {
      formData.append('couponCode', coupon.code);
    }

    // Inline Stripe Elements PaymentIntent flow
    if (paymentMethod === 'STRIPE' && hasInlineStripe) {
      try {
        let orderId: string;
        let clientSecret: string;

        // Reuse existing PaymentIntent if retrying after a card decline with unchanged total
        if (pendingStripeIntent && Math.abs(pendingStripeIntent.totalSnapshot - finalTotal) < 0.01) {
          orderId = pendingStripeIntent.orderId;
          clientSecret = pendingStripeIntent.clientSecret;
        } else {
          const res: any = await processCheckout(formData, cart, finalTotal, 'STRIPE', {
            stripeInline: true,
          });

          if (res.error) {
            if (res.error === 'payment_unavailable') {
              const fallback = res.fallbackPaymentMethod || (enableBankTransfer ? 'BANK_TRANSFER' : '');
              if (fallback) {
                setFallbackModal({
                  unavailableMethod: res.unavailableMethod || 'STRIPE',
                  fallbackMethod: fallback,
                });
                setIsProcessing(false);
                return;
              }
            }
            setStripeCardError(res.error);
            setIsProcessing(false);
            return;
          }

          if (!res.clientSecret || !res.orderId) {
            setStripeCardError('Stripe-Zahlung konnte nicht initialisiert werden. Bitte versuchen Sie es erneut.');
            setIsProcessing(false);
            return;
          }

          orderId = res.orderId;
          clientSecret = res.clientSecret;
          setPendingStripeIntent({
            orderId,
            clientSecret,
            paymentIntentId: res.paymentIntentId || '',
            totalSnapshot: finalTotal,
          });
        }

        const firstName = String(formData.get('firstName') || '').trim();
        const lastName = String(formData.get('lastName') || '').trim();
        const email = String(formData.get('email') || '').trim();
        const phone = String(formData.get('phone') || '').trim();
        const address1 = String(formData.get('address1') || '').trim();
        const address2 = String(formData.get('address2') || '').trim();
        const city = String(formData.get('city') || '').trim();
        const postalCode = String(formData.get('postalCode') || '').trim();

        const confirmRes = await stripeCardRef.current!.confirmCardPayment(clientSecret, {
          name: `${firstName} ${lastName}`.trim() || undefined,
          email: email || undefined,
          phone: phone || undefined,
          address: {
            line1: address1 || undefined,
            line2: address2 || undefined,
            city: city || undefined,
            postal_code: postalCode || undefined,
          },
        });

        if (confirmRes.error || !confirmRes.paymentIntentId) {
          setStripeCardError(confirmRes.error || 'Kartenzahlung fehlgeschlagen.');
          setIsProcessing(false);
          return;
        }

        // Verify payment server-side & finalize order (mark PAID, send emails, decrement stock)
        const serverConfirm = await confirmStripePaymentIntent(orderId, confirmRes.paymentIntentId);
        if (serverConfirm.error) {
          setStripeCardError(serverConfirm.error);
          setIsProcessing(false);
          return;
        }

        setPendingStripeIntent(null);
        clearCart();
        router.push('/checkout/success?orderId=' + orderId);
        return;
      } catch (err) {
        console.error('Inline Stripe checkout error:', err);
        setStripeCardError('Ein Fehler ist bei der Kartenzahlung aufgetreten. Bitte versuchen Sie es erneut.');
        setIsProcessing(false);
        return;
      }
    }
    
    const res: any = await processCheckout(formData, cart, finalTotal, paymentMethod as any);
    
    if (res.error) {
      if (res.error === 'payment_unavailable') {
        const fallback = res.fallbackPaymentMethod || (enableBankTransfer ? 'BANK_TRANSFER' : '');
        if (fallback) {
          setFallbackModal({
            unavailableMethod: res.unavailableMethod || paymentMethod,
            fallbackMethod: fallback,
          });
          setIsProcessing(false);
          return;
        }
      }
      alert(res.error);
      setIsProcessing(false);
      return;
    }

    if (res.directPaypal) {
      clearCart();
      setPaypalLinkOpened(false);
      setDirectPaypalModal(res.directPaypal);
      setIsProcessing(false);
      return;
    }

    if (res.redirectUrl) {
      clearCart();
      router.push(res.redirectUrl);
    } else if (paymentMethod === 'PAYPAL') {
      clearCart();
      router.push('/checkout/success?orderId=' + res.orderId);
    }
    
    setIsProcessing(false);
  };

  const handleSwitchToFallback = (fallbackMethod: string) => {
    setPaymentMethod(fallbackMethod);
    setFallbackModal(null);
    // Smooth scroll to payment section
    const elem = document.getElementById('payment-methods-section');
    if (elem) {
      elem.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const captureAbandonedCart = (e: React.FocusEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    setTimeout(async () => {
      const formData = new FormData(form);
      const email = formData.get('email') as string;
      if (email && email.includes('@') && cart.length > 0) {
        try {
          await fetch('/api/abandoned-cart', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email,
              firstName: formData.get('firstName') as string,
              lastName: formData.get('lastName') as string,
              phone: formData.get('phone') as string,
              cartData: cart,
              totalAmount: finalTotal
            })
          });
        } catch (err) {
          // Silent fail
        }
      }
    }, 100);
  };

  if (!isMounted) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-stone-600 font-medium text-sm">Bestelldetails werden geladen...</p>
      </div>
    );
  }

  if (directPaypalModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 overflow-y-auto">
        <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto">
          {/* PayPal Blue Header */}
          <div className="bg-gradient-to-r from-[#003087] to-[#0070ba] px-6 py-5 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight">{directPaypalModal.modalTitle}</h2>
                <p className="text-xs text-blue-100">Bestellung #{directPaypalModal.orderNumber} erfolgreich gespeichert</p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {/* Key Order Reference & Amount Card with 1-Click Copy */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-200">
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">Bestellnummer (Verwendungszweck)</div>
                  <div className="text-base font-black font-mono text-slate-900">#{directPaypalModal.orderNumber}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(`#${directPaypalModal.orderNumber}`, 'order')}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                >
                  {copiedField === 'order' ? '✓ Kopiert' : 'Kopieren'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">Zu zahlender Betrag</div>
                  <div className="text-xl font-black text-[#003087]">{directPaypalModal.formattedTotal}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(directPaypalModal.total.toFixed(2).replace('.', ','), 'amount')}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                >
                  {copiedField === 'amount' ? '✓ Kopiert' : 'Betrag kopieren'}
                </button>
              </div>
            </div>

            {/* Admin Configurable Instructions */}
            <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {directPaypalModal.modalInfo}
            </div>

            {/* Primary PayPal Payment Button */}
            <div className="space-y-3 pt-1">
              <a
                href={directPaypalModal.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPaypalLinkOpened(true)}
                className="w-full inline-flex items-center justify-center gap-2 bg-[#0070ba] hover:bg-[#003087] text-white font-extrabold text-base py-4 px-6 rounded-xl shadow-md transition-colors"
              >
                <span>{directPaypalModal.buttonLabel}</span>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>

              {paypalLinkOpened && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium text-center">
                  PayPal wurde in einem neuen Tab geöffnet. Nach Abschluss der Zahlung können Sie unten Ihre Bestellbestätigung ansehen.
                </div>
              )}

              <button
                type="button"
                onClick={() => router.push(directPaypalModal.successUrl)}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm transition cursor-pointer"
              >
                Zur Bestellbestätigung &amp; Übersicht →
              </button>
            </div>

            <p className="text-[11px] text-center text-slate-500 leading-relaxed">
              Eine Bestellbestätigung inklusive Rechnung und PayPal-Zahlungslink wurde ebenfalls an Ihre E-Mail-Adresse gesendet.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-white rounded-3xl p-8 sm:p-12 shadow-xl border border-stone-200/80 relative overflow-hidden">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-32 bg-red-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="w-20 h-20 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mb-6 shadow-sm">
            <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
            </svg>
          </div>

          <span className="inline-block px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase bg-amber-100 text-amber-900 border border-amber-300 mb-3">
            Warenkorb ist leer
          </span>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-stone-900 mb-3 tracking-tight">
            Ihr Warenkorb ist leer
          </h1>

          <p className="text-stone-600 text-base max-w-lg mx-auto leading-relaxed mb-8">
            Um zur Kasse zu gelangen, legen Sie bitte 
            <strong className="text-stone-900 font-semibold"> mindestens ein Produkt in Ihren Warenkorb</strong>. 
            Entdecken Sie unsere hochwertigen Haushaltsgeräte in unserem Sortiment.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-md mx-auto">
            <Link
              href="/produkt"
              className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-lg shadow-red-600/25 transition-all text-sm group"
            >
              <span>Zum Produktkatalog</span>
              <svg className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </Link>

            <Link
              href="/kontakt"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 bg-stone-900 hover:bg-stone-800 text-white font-semibold rounded-xl transition text-sm"
            >
              <span>💬 Kundenservice</span>
            </Link>
          </div>

          <div className="mt-8 pt-6 border-t border-stone-100 text-xs text-stone-700 flex items-center justify-center gap-2">
            <span>Benötigen Sie Hilfe bei Ihrer Bestellung?</span>
            <Link href="/kontakt" className="text-red-600 font-semibold hover:underline">
              Kundenservice kontaktieren
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 relative">
      {/* Modal / Alerte Fallback Mode de Paiement */}
      {fallbackModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-gray-100 text-left">
            <div className="w-14 h-14 mx-auto rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mb-5 text-2xl">
              ⚠️
            </div>
            
            <h3 className="text-xl font-bold text-gray-900 text-center mb-2">
              {t('payment_unavailable_title')}
            </h3>
            
            <p className="text-sm text-gray-600 text-center mb-6 leading-relaxed">
              {fallbackModal.unavailableMethod === 'STRIPE'
                ? t('payment_unavailable_stripe')
                : t('payment_unavailable_paypal')}
              <br />
              <span className="font-semibold text-gray-800 mt-2 block">
                {t('payment_fallback_suggestion', { method: getPaymentMethodName(fallbackModal.fallbackMethod) })}
              </span>
            </p>

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => handleSwitchToFallback(fallbackModal.fallbackMethod)}
                className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 px-6 rounded-xl shadow-lg shadow-orange-600/30 transition flex items-center justify-center gap-2"
              >
                <span>✓</span>
                <span>{t('continue_with_fallback', { method: getPaymentMethodName(fallbackModal.fallbackMethod) })}</span>
              </button>

              <button
                type="button"
                onClick={() => setFallbackModal(null)}
                className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium py-2.5 px-4 rounded-xl text-sm transition"
              >
                {t('remove_btn') || 'Annuler'}
              </button>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleCheckout} onBlurCapture={captureAbandonedCart} className="grid grid-cols-1 lg:grid-cols-12 gap-12">
        
        {/* Colonne de Gauche : Formulaire de Facturation */}
        <div className="lg:col-span-7 space-y-8">
          
          <div className="bg-gray-50 p-4 rounded text-sm text-gray-700">
            {t('have_coupon')} <button type="button" onClick={() => setShowCouponInput(!showCouponInput)} className="text-orange-700 hover:underline font-medium">{t('click_to_enter_code')}</button>
          </div>
          
          {showCouponInput && !coupon && (
            <div className="bg-white p-4 border border-gray-200 rounded">
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder={t('coupon_placeholder')} 
                  className="flex-grow px-4 py-2 border border-gray-200 rounded focus:ring-orange-500 focus:border-orange-500 text-sm"
                />
                <button type="button" onClick={handleApplyCoupon} className="bg-gray-900 text-white px-4 py-2 rounded text-sm font-medium hover:bg-gray-800 transition-colors">
                  {t('apply_btn')}
                </button>
              </div>
              {couponError && <p className="text-red-500 text-xs mt-2">{couponError}</p>}
            </div>
          )}
          
          {coupon && (
            <div className="bg-green-50 text-green-800 px-4 py-3 rounded-md flex justify-between items-center">
              <div>
                <span className="font-medium mr-2">{coupon.code}</span>
                <span className="text-sm opacity-90">{t('coupon_applied')}</span>
              </div>
              <button type="button" onClick={() => setCoupon(null)} className="text-sm font-medium text-green-700 hover:text-green-900">
                {t('remove_btn')}
              </button>
            </div>
          )}
          
          <div className="bg-gray-50 p-4 rounded text-sm text-gray-700">
            {t('already_customer')} <Link href="/login" className="text-orange-700 hover:underline font-medium">{t('click_to_login')}</Link>
          </div>

          <h2 className="text-2xl font-bold text-gray-900 mb-6">{t('billing_details')}</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('first_name')} <span className="text-red-500">*</span></label>
              <input type="text" name="firstName" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('last_name')} <span className="text-red-500">*</span></label>
              <input type="text" name="lastName" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
            </div>
          </div>

          {/* Firmenangaben & USt-IdNr. für Rechnungsstellung */}
          <div className="bg-stone-50/80 p-4 rounded-xl border border-stone-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
                <span>🏢</span> Firmenangaben &amp; USt-IdNr. (optional)
              </span>
              <span className="text-[11px] text-stone-700 bg-stone-200/70 px-2 py-0.5 rounded font-medium">
                Unternehmen &amp; Gewerbe
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Firmenname / Unternehmensbezeichnung
                </label>
                <input 
                  type="text" 
                  name="companyName" 
                  placeholder="z.B. Mustermann GmbH" 
                  className="w-full px-4 py-2 border border-gray-200 bg-white rounded focus:ring-red-500 focus:border-red-500 text-sm" 
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  USt-IdNr. / Steuer-Nr.
                </label>
                <input 
                  type="text" 
                  name="nif" 
                  placeholder="z.B. DE123456789" 
                  maxLength={25}
                  className="w-full px-4 py-2 border border-gray-200 bg-white rounded focus:ring-red-500 focus:border-red-500 text-sm font-mono" 
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('country_region')} <span className="text-red-500">*</span></label>
            <select 
              name="country" 
              required 
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500"
            >
              {zones.map((zone) => (
                <option key={zone.name} value={zone.name}>
                  {tCountries.has(zone.name as any) ? tCountries(zone.name as any) : zone.name}
                </option>
              ))}
              {zones.length === 0 && <option value="">{t('no_shipping_zones')}</option>}
            </select>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('street_address')} <span className="text-red-500">*</span></label>
              <input type="text" name="address1" placeholder={t('street_address_placeholder_1')} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
            </div>
            <div>
              <input type="text" name="address2" placeholder={t('street_address_placeholder_2')} className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('postcode_zip')} <span className="text-red-500">*</span></label>
            <input type="text" name="postalCode" defaultValue={customShipping?.postalCode || ''} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('city')} <span className="text-red-500">*</span></label>
            <input type="text" name="city" defaultValue={customShipping?.district || ''} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('phone_optional')}</label>
            <input type="tel" name="phone" className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('email_address')} <span className="text-red-500">*</span></label>
            <input type="email" name="email" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <input type="checkbox" id="createAccount" name="createAccount" className="w-4 h-4 text-orange-700 rounded border-gray-300 focus:ring-orange-500" />
            <label htmlFor="createAccount" className="text-sm text-gray-700 cursor-pointer">{t('create_account_question')}</label>
          </div>

          <div className="flex items-center gap-2 pt-4">
            <input 
              type="checkbox" 
              id="shipToDifferentAddress" 
              name="shipToDifferentAddress" 
              checked={shipToDifferentAddress}
              onChange={(e) => setShipToDifferentAddress(e.target.checked)}
              className="w-5 h-5 text-orange-700 rounded border-gray-300 focus:ring-orange-500" 
            />
            <label htmlFor="shipToDifferentAddress" className="text-lg font-bold text-gray-900 cursor-pointer">{t('ship_different_address')}</label>
          </div>

          {shipToDifferentAddress && (
            <div className="space-y-6 mt-4 p-6 border border-gray-200 rounded-lg bg-white">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('first_name')} <span className="text-red-500">*</span></label>
                  <input type="text" name="shippingFirstName" placeholder={t('first_name')} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('last_name')} <span className="text-red-500">*</span></label>
                  <input type="text" name="shippingLastName" placeholder={t('last_name')} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('company_name')}</label>
                <input type="text" name="shippingCompany" className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('country_region')} <span className="text-red-500">*</span></label>
                <select 
                  name="shippingCountry" 
                  required 
                  value={shippingCountry}
                  onChange={(e) => setShippingCountry(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500"
                >
                  {zones.map((zone) => (
                    <option key={zone.name} value={zone.name}>{zone.name}</option>
                  ))}
                  {zones.length === 0 && <option value="">{t('no_shipping_zones')}</option>}
                </select>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('street_address')} <span className="text-red-500">*</span></label>
                  <input type="text" name="shippingAddress1" placeholder={t('street_address_placeholder_1')} required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
                </div>
                <div>
                  <input type="text" name="shippingAddress2" placeholder={t('street_address_placeholder_2')} className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('postcode_zip')} <span className="text-red-500">*</span></label>
                <input type="text" name="shippingPostalCode" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('city')} <span className="text-red-500">*</span></label>
                <input type="text" name="shippingCity" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('phone')} <span className="text-red-500">*</span></label>
                <input type="tel" name="shippingPhone" required className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500" />
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('order_notes')}</label>
            <textarea 
              name="orderNotes" 
              rows={3} 
              placeholder={t('order_notes_placeholder')}
              className="w-full px-4 py-2 border border-gray-200 bg-gray-50 rounded focus:ring-orange-500 focus:border-orange-500"
            ></textarea>
          </div>

        </div>

        {/* Right Column: Summary and Payment */}
        <div className="lg:col-span-5">
          <div className="bg-gray-50 p-6 sm:p-8 rounded-lg border border-gray-100 sticky top-8">
            <h2 className="text-2xl font-bold text-gray-900 mb-6">{t('your_order')}</h2>
            
            <div className="border-b border-gray-200 pb-4 mb-4">
              <div className="flex justify-between font-bold text-sm text-gray-900 mb-4">
                <span>{t('product')}</span>
                <span>{t('subtotal')}</span>
              </div>
              
              {cart.map((item, index) => (
                <div key={index} className="flex justify-between text-sm text-gray-600 mb-4">
                  <div className="pr-4">
                    {item.title} <strong className="text-gray-900">× {item.quantity}</strong>
                  </div>
                  <div className="whitespace-nowrap font-medium text-gray-900">
                    {formatPrice(item.price * item.quantity)}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-b border-gray-200 pb-4 mb-4 flex justify-between text-sm font-bold text-gray-900">
              <span>{t('subtotal')}</span>
              <span>{formatPrice(cartTotal)}</span>
            </div>

            {coupon && (
              <div className="border-b border-gray-200 pb-4 mb-4 flex justify-between text-sm font-bold text-green-600">
                <span>{t('discount', { code: coupon.code })}</span>
                <span>-{formatPrice(discountAmount)}</span>
              </div>
            )}

            {customShipping && (
              <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-300 rounded-xl text-xs text-emerald-950 flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">🚛</span>
                  <div>
                    <span className="font-extrabold text-xs sm:text-sm block text-emerald-950">Berechnete Versandkosten Frank Hausgeräte</span>
                    <span className="text-emerald-700 font-medium">{customShipping.label} • {customShipping.district || 'Deutschland'}</span>
                  </div>
                </div>
                <span className="font-black text-xs sm:text-sm bg-emerald-600 text-white px-2.5 py-1 rounded-md shrink-0">
                  {customShipping.rate === 0 ? 'KOSTENLOS' : `${customShipping.rate.toFixed(2)} €`}
                </span>
              </div>
            )}

            <div className="border-b border-gray-200 pb-4 mb-4 flex justify-between text-sm text-gray-900">
              <span className="font-bold">{t('shipping')}</span>
              <div className="text-right space-y-2">
                {activeMethods.length === 0 ? (
                  <div className="text-gray-500 text-sm">{t('no_shipping_method')}</div>
                ) : (
                  activeMethods.map((method) => (
                    <label key={method.id} className="flex items-center justify-end gap-2 cursor-pointer">
                      <span className="text-gray-600">{method.type}: {formatPrice(method.rate)}</span>
                      <input 
                        type="radio" 
                        name="shippingMethod" 
                        value={method.id} 
                        checked={effectiveShippingMethodId === method.id} 
                        onChange={() => setShippingMethodId(method.id)} 
                        className="text-orange-700 focus:ring-orange-500" 
                      />
                    </label>
                  ))
                )}
                {(() => {
                  const freeMethod = (activeZone?.methods || []).find(m => m.minOrderAmount && m.minOrderAmount > 0 && currentSubtotal < m.minOrderAmount);
                  if (freeMethod && freeMethod.minOrderAmount) {
                    const diff = freeMethod.minOrderAmount - currentSubtotal;
                    return (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mt-2 text-right">
                        🚚 Noch <span className="font-bold text-red-600">{formatPrice(diff)}</span> bis zum <span className="font-semibold text-emerald-700">kostenlosen Versand</span>!
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
            </div>

            <div className="flex justify-between text-lg font-bold text-gray-900 mb-8">
              <span>{t('total')}</span>
              <span>{formatPrice(finalTotal)}</span>
            </div>

            {/* Payment method accordion */}
            <div id="payment-methods-section" className="space-y-4 mb-8">
              {!enableBankTransfer && !enableStripe && !enablePaypal && (
                <div className="p-4 bg-red-50 text-red-600 rounded text-sm text-center font-medium">
                  {t('no_payment_method')}
                </div>
              )}

              {/* Virement Bancaire */}
              {enableBankTransfer && (
                <div className="border border-gray-200 rounded overflow-hidden">
                  <label className="flex items-center p-4 bg-gray-100 cursor-pointer border-b border-gray-200">
                    <input 
                      type="radio" 
                      name="payment" 
                      value="BANK_TRANSFER"
                      checked={paymentMethod === 'BANK_TRANSFER'} 
                      onChange={() => setPaymentMethod('BANK_TRANSFER')}
                      className="w-4 h-4 text-orange-700 mr-3 focus:ring-orange-500" 
                    />
                    <span className="font-medium text-gray-900">{t('direct_bank_transfer')}</span>
                  </label>
                  {paymentMethod === 'BANK_TRANSFER' && (
                    <div className="p-4 bg-gray-50 text-sm text-gray-600">
                      <p className="bg-gray-200/50 p-4 rounded text-gray-600 whitespace-pre-wrap">
                        {settings.BANK_TRANSFER_CHECKOUT_MESSAGE || t('bank_transfer_msg')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Stripe (Carte Bancaire) */}
              {enableStripe && (
                <div className="border border-gray-200 rounded overflow-hidden">
                  <label className="flex items-center p-4 bg-gray-100 cursor-pointer border-b border-gray-200">
                    <input 
                      type="radio" 
                      name="payment" 
                      value="STRIPE"
                      checked={paymentMethod === 'STRIPE'} 
                      onChange={() => setPaymentMethod('STRIPE')}
                      className="w-4 h-4 text-orange-700 mr-3 focus:ring-orange-500" 
                    />
                    <span className="font-medium text-gray-900">{t('credit_card_stripe')}</span>
                  </label>
                  {paymentMethod === 'STRIPE' && (
                    <div className="p-4 bg-gray-50 text-sm text-gray-600">
                      {hasInlineStripe ? (
                        <StripeCardFields
                          ref={stripeCardRef}
                          publishableKey={stripePublicKey}
                          externalError={stripeCardError}
                        />
                      ) : (
                        <p className="bg-gray-200/50 p-4 rounded text-gray-600">
                          {t('stripe_msg')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* PayPal */}
              {enablePaypal && (
                <div className="border border-gray-200 rounded overflow-hidden">
                  <label className="flex items-center p-4 bg-gray-100 cursor-pointer">
                    <input 
                      type="radio" 
                      name="payment" 
                      value="PAYPAL"
                      checked={paymentMethod === 'PAYPAL'} 
                      onChange={() => setPaymentMethod('PAYPAL')}
                      className="w-4 h-4 text-orange-700 mr-3 focus:ring-orange-500" 
                    />
                    <span className="font-medium text-gray-900">{t('paypal')}</span>
                  </label>
                  {paymentMethod === 'PAYPAL' && (
                    <div className="p-4 bg-gray-50 text-sm text-gray-600">
                      <p className="bg-gray-200/50 p-4 rounded text-gray-600">
                        {t('paypal_msg')}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="text-xs text-gray-500 mb-6">
              {t('privacy_policy_msg_1')}<Link href="/privacy" className="text-orange-700 hover:underline">{t('privacy_policy_link')}</Link>{t('privacy_policy_msg_2')}
            </div>

            <button 
              type="submit" 
              disabled={isProcessing || cart.length === 0 || !paymentMethod}
              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-4 px-6 rounded transition-colors flex justify-center items-center disabled:opacity-50"
            >
              {isProcessing ? t('processing') : t('place_order')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
