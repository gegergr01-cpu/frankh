export type PayPalMode = 'API' | 'DIRECT_LINK';

export const DEFAULT_PAYPAL_DIRECT_MODAL_TITLE = 'Zahlung per PayPal';
export const DEFAULT_PAYPAL_DIRECT_MODAL_INFO =
  'Ihre Bestellung #{orderId} wurde erfolgreich gespeichert. Klicken Sie auf den Button unten, um den Betrag von {total} direkt über PayPal zu bezahlen. Bitte geben Sie bei der Zahlung unbedingt Ihre Bestellnummer #{orderId} als Verwendungszweck an.';
export const DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL = 'Jetzt mit PayPal bezahlen';

const ALLOWED_PAYPAL_HOSTS = new Set([
  'paypal.me',
  'www.paypal.me',
  'paypal.com',
  'www.paypal.com',
  'sandbox.paypal.com',
  'www.sandbox.paypal.com',
]);

/**
 * Strictly validates that a PayPal direct payment link uses HTTPS and points
 * exclusively to an official PayPal domain (prevents phishing / open-redirect / XSS).
 */
export function validatePayPalDirectLink(rawUrl: string | null | undefined): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Bitte geben Sie einen PayPal-Zahlungslink an.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Ungültige URL. Beispiel: https://paypal.me/IhrName oder https://www.paypal.com/ncp/payment/...',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Der PayPal-Link muss aus Sicherheitsgründen mit https:// beginnen.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_PAYPAL_HOSTS.has(host)) {
    return {
      valid: false,
      error: 'Nur offizielle PayPal-Domains sind erlaubt (paypal.me oder paypal.com).',
    };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Builds the final PayPal direct payment URL from a server-verified order total.
 * If `appendAmount` is true and the URL is a PayPal.Me profile link (without an amount already),
 * appends `/<amount><currency>` (e.g. `https://paypal.me/frankhausgeraete/242.99EUR`) so the
 * exact server-verified amount is pre-filled for the customer.
 */
export function buildPayPalDirectPaymentUrl(
  rawBaseUrl: string | null | undefined,
  verifiedAmount: number,
  currencyCode: string = 'EUR',
  appendAmount: boolean = true
): string | null {
  const check = validatePayPalDirectLink(rawBaseUrl);
  if (!check.valid || !check.normalizedUrl) return null;

  if (!appendAmount || !Number.isFinite(verifiedAmount) || verifiedAmount <= 0) {
    return check.normalizedUrl;
  }

  try {
    const parsed = new URL(check.normalizedUrl);
    const host = parsed.hostname.toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);
    const safeAmount = verifiedAmount.toFixed(2);
    const safeCurrency = (currencyCode || 'EUR').toUpperCase();

    // https://paypal.me/<username> -> https://paypal.me/<username>/242.99EUR
    if ((host === 'paypal.me' || host === 'www.paypal.me') && segments.length === 1) {
      parsed.pathname = `/${segments[0]}/${safeAmount}${safeCurrency}`;
      return parsed.toString();
    }

    // https://www.paypal.com/paypalme/<username> -> https://www.paypal.com/paypalme/<username>/242.99EUR
    if (
      (host === 'paypal.com' || host === 'www.paypal.com') &&
      segments.length === 2 &&
      segments[0].toLowerCase() === 'paypalme'
    ) {
      parsed.pathname = `/paypalme/${segments[1]}/${safeAmount}${safeCurrency}`;
      return parsed.toString();
    }

    return parsed.toString();
  } catch {
    return check.normalizedUrl;
  }
}
