'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updateSettingsBatch } from '@/actions/settings';
import {
  DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL,
  DEFAULT_PAYPAL_DIRECT_MODAL_INFO,
  DEFAULT_PAYPAL_DIRECT_MODAL_TITLE,
  validatePayPalDirectLink,
  type PayPalMode,
} from '@/lib/paypal';

export default function PaymentsForm({ initialSettings }: { initialSettings: Record<string, string> }) {
  const tSettings = useTranslations('AdminSettings');
  const router = useRouter();
  
  const [enableStripe, setEnableStripe] = useState(initialSettings.ENABLE_STRIPE !== 'false');
  const [enablePaypal, setEnablePaypal] = useState(initialSettings.ENABLE_PAYPAL !== 'false');
  const [enableBankTransfer, setEnableBankTransfer] = useState(initialSettings.ENABLE_BANK_TRANSFER !== 'false');
  const [stripePublicKey, setStripePublicKey] = useState(initialSettings.STRIPE_PUBLIC_KEY || '');
  const [stripeSecretKey, setStripeSecretKey] = useState(initialSettings.STRIPE_SECRET_KEY || '');
  const [paypalMode, setPaypalMode] = useState<PayPalMode>(
    initialSettings.PAYPAL_MODE === 'DIRECT_LINK' ? 'DIRECT_LINK' : 'API'
  );
  const [paypalClientId, setPaypalClientId] = useState(initialSettings.PAYPAL_CLIENT_ID || '');
  const [paypalSecret, setPaypalSecret] = useState(initialSettings.PAYPAL_SECRET || '');
  const [paypalDirectLink, setPaypalDirectLink] = useState(initialSettings.PAYPAL_DIRECT_LINK || '');
  const [paypalDirectAppendAmount, setPaypalDirectAppendAmount] = useState(
    initialSettings.PAYPAL_DIRECT_APPEND_AMOUNT !== 'false'
  );
  const [paypalDirectModalTitle, setPaypalDirectModalTitle] = useState(
    initialSettings.PAYPAL_DIRECT_MODAL_TITLE || DEFAULT_PAYPAL_DIRECT_MODAL_TITLE
  );
  const [paypalDirectModalInfo, setPaypalDirectModalInfo] = useState(
    initialSettings.PAYPAL_DIRECT_MODAL_INFO || DEFAULT_PAYPAL_DIRECT_MODAL_INFO
  );
  const [paypalDirectButtonLabel, setPaypalDirectButtonLabel] = useState(
    initialSettings.PAYPAL_DIRECT_BUTTON_LABEL || DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL
  );
  const [bankTransferIban, setBankTransferIban] = useState(initialSettings.BANK_TRANSFER_IBAN || '');
  const [bankTransferBic, setBankTransferBic] = useState(initialSettings.BANK_TRANSFER_BIC || '');
  const [bankTransferAccountHolder, setBankTransferAccountHolder] = useState(initialSettings.BANK_TRANSFER_ACCOUNT_HOLDER || '');
  const [bankTransferBankName, setBankTransferBankName] = useState(initialSettings.BANK_TRANSFER_BANK_NAME || '');
  const [bankTransferEmailTitle, setBankTransferEmailTitle] = useState(initialSettings.BANK_TRANSFER_EMAIL_TITLE || 'Angaben zur Banküberweisung (Vorkasse)');
  const [bankTransferEmailIntro, setBankTransferEmailIntro] = useState(initialSettings.BANK_TRANSFER_EMAIL_INTRO || 'Bitte überweisen Sie den Gesamtbetrag auf das unten angegebene Bankkonto. Bitte geben Sie unbedingt Ihre Bestellnummer #{orderId} als Verwendungszweck an.');
  const [bankTransferReferencePrefix, setBankTransferReferencePrefix] = useState(initialSettings.BANK_TRANSFER_REFERENCE_PREFIX || 'Bestellnummer #{orderId}');
  const [bankTransferEmailOutro, setBankTransferEmailOutro] = useState(initialSettings.BANK_TRANSFER_EMAIL_OUTRO || initialSettings.BANK_TRANSFER_INSTRUCTIONS || 'Nach Eingang Ihrer Überweisung wird Ihre Bestellung umgehend vorbereitet und an Sie versendet.');
  const [bankTransferCheckoutMessage, setBankTransferCheckoutMessage] = useState(initialSettings.BANK_TRANSFER_CHECKOUT_MESSAGE || 'Veuillez effectuer le virement sur le compte ci-dessous.');
  const [bankTransferInstructions, setBankTransferInstructions] = useState(initialSettings.BANK_TRANSFER_INSTRUCTIONS || 'Your order will be processed upon payment receipt.');

  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setErrorMessage('');

    // Validate PayPal direct link client-side before sending when Direct Link mode is active
    if (enablePaypal && paypalMode === 'DIRECT_LINK') {
      const check = validatePayPalDirectLink(paypalDirectLink);
      if (!check.valid) {
        setErrorMessage(check.error || 'Ungültiger PayPal-Link.');
        return;
      }
    }

    setIsLoading(true);
    
    const res = await updateSettingsBatch({
      ENABLE_STRIPE: enableStripe.toString(),
      ENABLE_PAYPAL: enablePaypal.toString(),
      ENABLE_BANK_TRANSFER: enableBankTransfer.toString(),
      STRIPE_PUBLIC_KEY: stripePublicKey,
      STRIPE_SECRET_KEY: stripeSecretKey,
      PAYPAL_MODE: paypalMode,
      PAYPAL_CLIENT_ID: paypalClientId,
      PAYPAL_SECRET: paypalSecret,
      PAYPAL_DIRECT_LINK: paypalDirectLink.trim(),
      PAYPAL_DIRECT_APPEND_AMOUNT: paypalDirectAppendAmount.toString(),
      PAYPAL_DIRECT_MODAL_TITLE: paypalDirectModalTitle,
      PAYPAL_DIRECT_MODAL_INFO: paypalDirectModalInfo,
      PAYPAL_DIRECT_BUTTON_LABEL: paypalDirectButtonLabel,
      BANK_TRANSFER_IBAN: bankTransferIban,
      BANK_TRANSFER_BIC: bankTransferBic,
      BANK_TRANSFER_ACCOUNT_HOLDER: bankTransferAccountHolder,
      BANK_TRANSFER_BANK_NAME: bankTransferBankName,
      BANK_TRANSFER_EMAIL_TITLE: bankTransferEmailTitle,
      BANK_TRANSFER_EMAIL_INTRO: bankTransferEmailIntro,
      BANK_TRANSFER_REFERENCE_PREFIX: bankTransferReferencePrefix,
      BANK_TRANSFER_EMAIL_OUTRO: bankTransferEmailOutro,
      BANK_TRANSFER_INSTRUCTIONS: bankTransferEmailOutro,
      BANK_TRANSFER_CHECKOUT_MESSAGE: bankTransferCheckoutMessage
    });

    if (res?.error) {
      setErrorMessage(res.error);
      setIsLoading(false);
      return;
    }

    setMessage(tSettings('update_success'));
    setIsLoading(false);
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8 bg-white p-6 rounded-lg shadow-sm border border-gray-200">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Payments Configuration</h2>
        <p className="text-gray-500 mt-1">{tSettings('payment_enable_desc')}</p>
      </div>
      {errorMessage && <div className="bg-red-50 text-red-700 p-4 rounded-md border border-red-200 font-medium">{errorMessage}</div>}
      {message && <div className="bg-green-50 text-green-700 p-4 rounded-md border border-green-200">{message}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-gray-50 p-6 rounded-lg border border-gray-200">
        <div className="md:col-span-2 flex items-center justify-between border-b pb-2 mb-4">
          <h4 className="text-md font-bold text-gray-900">{tSettings('stripe_config')}</h4>
          <div className="flex items-center gap-3">  <button type="button" role="switch" aria-checked={enableStripe} onClick={() => setEnableStripe(!enableStripe)} className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${enableStripe ? "bg-blue-600" : "bg-gray-200"}`}>    <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${enableStripe ? "translate-x-5" : "translate-x-0"}`} />  </button>  <span className="text-sm font-medium text-gray-700 cursor-pointer" onClick={() => setEnableStripe(!enableStripe)}>{tSettings('enable_this_mode')}</span></div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('stripe_public_key')}</label>
          <input type="text" value={stripePublicKey} onChange={(e) => setStripePublicKey(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" placeholder="pk_test_..." />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('stripe_secret_key')}</label>
          <input type="password" value={stripeSecretKey} onChange={(e) => setStripeSecretKey(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" placeholder="sk_test_..." />
        </div>

        <div className="md:col-span-2 mt-4 flex items-center justify-between border-b pb-2 mb-4">
          <h4 className="text-md font-bold text-gray-900">{tSettings('paypal_config')}</h4>
          <div className="flex items-center gap-3">  <button type="button" role="switch" aria-checked={enablePaypal} onClick={() => setEnablePaypal(!enablePaypal)} className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${enablePaypal ? "bg-blue-600" : "bg-gray-200"}`}>    <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${enablePaypal ? "translate-x-5" : "translate-x-0"}`} />  </button>  <span className="text-sm font-medium text-gray-700 cursor-pointer" onClick={() => setEnablePaypal(!enablePaypal)}>{tSettings('enable_this_mode')}</span></div>
        </div>

        {/* PayPal Mode Selector (Option 1: API vs Option 2: Direct Link) */}
        <div className="md:col-span-2 space-y-2">
          <label className="block text-sm font-semibold text-gray-800">PayPal Zahlungsmodus / Mode PayPal</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPaypalMode('API')}
              className={`p-3.5 rounded-lg border text-left transition cursor-pointer ${
                paypalMode === 'API'
                  ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                  : 'bg-white border-gray-300 hover:bg-gray-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">Option 1 : PayPal API</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${paypalMode === 'API' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                  {paypalMode === 'API' ? 'Aktiv' : 'Inaktiv'}
                </span>
              </div>
              <p className="text-xs text-gray-600 mt-1">
                Automatischer Checkout über Client ID &amp; Secret mit sofortiger Zahlungsbestätigung.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setPaypalMode('DIRECT_LINK')}
              className={`p-3.5 rounded-lg border text-left transition cursor-pointer ${
                paypalMode === 'DIRECT_LINK'
                  ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                  : 'bg-white border-gray-300 hover:bg-gray-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">Option 2 : Direkter Zahlungslink</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${paypalMode === 'DIRECT_LINK' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
                  {paypalMode === 'DIRECT_LINK' ? 'Aktiv' : 'Inaktiv'}
                </span>
              </div>
              <p className="text-xs text-gray-600 mt-1">
                Öffnet ein Infofenster (Modal) mit Bestellnummer, Betrag &amp; Ihrem direkten PayPal-Link.
              </p>
            </button>
          </div>
        </div>

        {paypalMode === 'API' ? (
          <>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('paypal_client_id')}</label>
              <input type="text" value={paypalClientId} onChange={(e) => setPaypalClientId(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 bg-white" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('paypal_secret')}</label>
              <input type="password" value={paypalSecret} onChange={(e) => setPaypalSecret(e.target.value)} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 bg-white" />
            </div>
          </>
        ) : (
          <div className="md:col-span-2 space-y-4 bg-white p-5 rounded-lg border border-blue-200">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-gray-800 mb-1">
                  Direkter PayPal-Zahlungslink (HTTPS) *
                </label>
                <p className="text-xs text-gray-500 mb-2">
                  Nur offizielle PayPal-URLs erlaubt (z. B. <code className="bg-gray-100 px-1 rounded">https://paypal.me/IhrName</code> oder <code className="bg-gray-100 px-1 rounded">https://www.paypal.com/ncp/payment/...</code>).
                </p>
                <input
                  type="url"
                  value={paypalDirectLink}
                  onChange={(e) => setPaypalDirectLink(e.target.value)}
                  placeholder="https://paypal.me/frankhausgeraete"
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 font-mono text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="flex items-start gap-2.5 text-xs text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paypalDirectAppendAmount}
                    onChange={(e) => setPaypalDirectAppendAmount(e.target.checked)}
                    className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <strong className="text-gray-900">Betrag automatisch an PayPal.Me-Link anhängen</strong> (empfohlen — erzeugt automatisch <code className="bg-gray-100 px-1 rounded">/242.99EUR</code> bei <code className="bg-gray-100 px-1 rounded">paypal.me/Name</code>, damit der Kunde den exakten Betrag bezahlt).
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Modal-Titel</label>
                <input
                  type="text"
                  value={paypalDirectModalTitle}
                  onChange={(e) => setPaypalDirectModalTitle(e.target.value)}
                  placeholder="Zahlung per PayPal"
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Text auf dem Zahlungs-Button</label>
                <input
                  type="text"
                  value={paypalDirectButtonLabel}
                  onChange={(e) => setPaypalDirectButtonLabel(e.target.value)}
                  placeholder="Jetzt mit PayPal bezahlen"
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Hinweistext im Modal</label>
                <p className="text-xs text-gray-500 mb-1.5">
                  Verfügbare Platzhalter: <code className="bg-gray-100 px-1 rounded">{'{orderId}'}</code> (Bestellnummer) und <code className="bg-gray-100 px-1 rounded">{'{total}'}</code> (Gesamtbetrag).
                </p>
                <textarea
                  rows={3}
                  value={paypalDirectModalInfo}
                  onChange={(e) => setPaypalDirectModalInfo(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 text-sm"
                />
              </div>
            </div>

            {/* Live Modal Preview */}
            <div className="pt-3 border-t border-gray-100">
              <div className="text-xs font-bold text-blue-900 mb-2">Vorschau Kunden-Modal (Direktlink)</div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-2.5 text-xs">
                <div className="font-bold text-sm text-[#003087]">{paypalDirectModalTitle || DEFAULT_PAYPAL_DIRECT_MODAL_TITLE}</div>
                <p className="text-gray-700 whitespace-pre-line leading-relaxed">
                  {(paypalDirectModalInfo || DEFAULT_PAYPAL_DIRECT_MODAL_INFO)
                    .replace(/#+\s*\{orderId\}/g, '#72AB53')
                    .replace(/\{orderId\}/g, '#72AB53')
                    .replace(/\{total\}/g, '242,99 €')}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0070ba] text-white font-bold text-xs">
                    {paypalDirectButtonLabel || DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL} →
                  </span>
                  <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded">
                    Bestellstatus bleibt <strong>Ausstehend</strong> bis zur manuellen Zahlungsprüfung im PayPal-Konto.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="md:col-span-2 mt-4 flex items-center justify-between border-b pb-2 mb-4">
          <h4 className="text-md font-bold text-gray-900">{tSettings('bank_transfer_config') || 'Banküberweisung (Vorkasse)'}</h4>
          <div className="flex items-center gap-3">
            <button type="button" role="switch" aria-checked={enableBankTransfer} onClick={() => setEnableBankTransfer(!enableBankTransfer)} className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${enableBankTransfer ? "bg-blue-600" : "bg-gray-200"}`}>
              <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${enableBankTransfer ? "translate-x-5" : "translate-x-0"}`} />
            </button>
            <span className="text-sm font-medium text-gray-700 cursor-pointer" onClick={() => setEnableBankTransfer(!enableBankTransfer)}>{tSettings('enable_this_mode')}</span>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('account_holder') || 'Kontoinhaber'}</label>
          <input type="text" value={bankTransferAccountHolder} onChange={(e) => setBankTransferAccountHolder(e.target.value)} placeholder="z. B. Frank Hausgeräte e. K." className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('bank_name') || 'Bankname'}</label>
          <input type="text" value={bankTransferBankName} onChange={(e) => setBankTransferBankName(e.target.value)} placeholder="z. B. Sparkasse / Volksbank" className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('iban') || 'IBAN'}</label>
          <input type="text" value={bankTransferIban} onChange={(e) => setBankTransferIban(e.target.value)} placeholder="DE..." className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 font-mono" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('bic_swift') || 'BIC / SWIFT'}</label>
          <input type="text" value={bankTransferBic} onChange={(e) => setBankTransferBic(e.target.value)} placeholder="GENODEF1..." className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500 font-mono" />
        </div>

        <div className="md:col-span-2 pt-4 border-t border-gray-200">
          <h5 className="text-sm font-bold text-gray-900 mb-1">{tSettings('bank_transfer_email_section') || 'Anpassung des Überweisungsblocks (E-Mail & Bestellbestätigung)'}</h5>
          <p className="text-xs text-gray-500 mb-4">{tSettings('bank_transfer_email_desc') || 'Passen Sie alle Texte des Überweisungsblocks an, der dem Kunden in der Bestätigungs-E-Mail und auf der Checkout-Erfolgsseite (/checkout/success) angezeigt wird.'}</p>
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('bank_transfer_email_title') || 'Titel des Blocks im E-Mail'}</label>
          <input type="text" value={bankTransferEmailTitle} onChange={(e) => setBankTransferEmailTitle(e.target.value)} placeholder="Angaben zur Banküberweisung (Vorkasse)" className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">{tSettings('bank_transfer_email_intro') || 'Einleitungstext / Anweisung'}</label>
          <p className="text-xs text-gray-500 mb-2">{tSettings('bank_transfer_email_intro_help') || 'Verfügbare Platzhalter: {orderId} (Bestellnummer), {total} (Gesamtbetrag)'}</p>
          <textarea value={bankTransferEmailIntro} onChange={(e) => setBankTransferEmailIntro(e.target.value)} rows={3} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">{tSettings('bank_transfer_reference_prefix') || 'Verwendungszweck (Format)'}</label>
          <p className="text-xs text-gray-500 mb-2">{tSettings('bank_transfer_reference_help') || 'Platzhalter {orderId} wird automatisch durch die jeweilige Bestellnummer ersetzt.'}</p>
          <input type="text" value={bankTransferReferencePrefix} onChange={(e) => setBankTransferReferencePrefix(e.target.value)} placeholder="Bestellnummer #{orderId}" className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('bank_transfer_email_outro') || 'Abschlusstext / Nachweis'}</label>
          <textarea value={bankTransferEmailOutro} onChange={(e) => setBankTransferEmailOutro(e.target.value)} rows={2} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>

        <div className="md:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-2">{tSettings('checkout_message') || 'Hinweis auf der Kassen-Seite (Checkout)'}</label>
          <textarea value={bankTransferCheckoutMessage} onChange={(e) => setBankTransferCheckoutMessage(e.target.value)} rows={2} className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-blue-500" />
        </div>

        {/* Live Visual Preview of the Email Box */}
        <div className="md:col-span-2 mt-4 pt-4 border-t border-gray-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-sm font-bold text-gray-900">{tSettings('bank_transfer_preview') || 'Live-Vorschau in der Kunden-E-Mail'}</label>
            <span className="text-xs bg-orange-100 text-orange-800 font-semibold px-2.5 py-0.5 rounded-full">E-Mail-Ausschnitt</span>
          </div>
          <p className="text-xs text-gray-500 mb-4">{tSettings('bank_transfer_preview_desc') || 'So sieht der Informationsblock in der Bestellbestätigung des Kunden aus:'}</p>

          <div className="rounded-lg p-5 border border-[#fed7aa] bg-[#fff7ed] text-[#1e293b] shadow-sm">
            <h4 className="text-base font-bold text-[#c2410c] mb-3 flex items-center gap-2">
              <span>💳</span> {bankTransferEmailTitle || 'Angaben zur Banküberweisung (Vorkasse)'}
            </h4>
            <p className="text-xs text-[#431407] mb-4 leading-relaxed whitespace-pre-line">
              {(bankTransferEmailIntro || 'Bitte überweisen Sie den Gesamtbetrag...')
                .replace(/#+\s*\{orderId\}/g, '#72AB53')
                .replace(/\{orderId\}/g, '#72AB53')
                .replace(/\{total\}/g, '402,69 €')}
            </p>
            <div className="bg-white/90 rounded-md p-3.5 border border-[#fed7aa]/50 text-xs text-[#1e293b] space-y-2 mb-3">
              {bankTransferAccountHolder && (
                <div className="flex flex-col sm:flex-row sm:justify-between py-0.5 border-b border-orange-50">
                  <span className="text-[#7c2d12] font-medium">Kontoinhaber:</span>
                  <span className="font-bold text-slate-900">{bankTransferAccountHolder}</span>
                </div>
              )}
              {bankTransferIban && (
                <div className="flex flex-col sm:flex-row sm:justify-between py-0.5 border-b border-orange-50 font-mono">
                  <span className="text-[#7c2d12] font-medium font-sans">IBAN:</span>
                  <span className="font-bold text-slate-900 tracking-wider">{bankTransferIban}</span>
                </div>
              )}
              {bankTransferBic && (
                <div className="flex flex-col sm:flex-row sm:justify-between py-0.5 border-b border-orange-50 font-mono">
                  <span className="text-[#7c2d12] font-medium font-sans">BIC / SWIFT:</span>
                  <span className="font-bold text-slate-900 tracking-wider">{bankTransferBic}</span>
                </div>
              )}
              {bankTransferBankName && (
                <div className="flex flex-col sm:flex-row sm:justify-between py-0.5 border-b border-orange-50">
                  <span className="text-[#7c2d12] font-medium">Bank:</span>
                  <span className="font-bold text-slate-900">{bankTransferBankName}</span>
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:justify-between py-1">
                <span className="text-[#7c2d12] font-medium">Verwendungszweck:</span>
                <span className="font-bold text-[#c2410c]">
                  {(bankTransferReferencePrefix || 'Bestellnummer #{orderId}')
                    .replace(/#+\s*\{orderId\}/g, '#72AB53')
                    .replace(/\{orderId\}/g, '#72AB53')}
                </span>
              </div>
            </div>
            {bankTransferEmailOutro && (
              <p className="text-xs text-[#9a3412] leading-relaxed italic">
                {bankTransferEmailOutro
                  .replace(/#+\s*\{orderId\}/g, '#72AB53')
                  .replace(/\{orderId\}/g, '#72AB53')
                  .replace(/\{total\}/g, '402,69 €')}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-gray-200">
        <button type="submit" disabled={isLoading} className="px-4 py-2 bg-gray-900 text-white rounded-md hover:bg-gray-800 disabled:bg-gray-400 text-sm font-semibold transition-colors">
          {isLoading ? tSettings('saving') : (tSettings('save_changes') || 'Save changes')}
        </button>
      </div>
    </form>
  );
}