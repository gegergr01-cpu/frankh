/**
 * Canonical short order number format used consistently across:
 * - Checkout Success page
 * - Confirmation & Admin emails (including Bank Transfer reference)
 * - Automatic Invoice PDFs (RE-XXXXXX)
 * - Customer Account, Order Tracking & Admin Order views
 */
export function formatOrderNumber(orderId: string | null | undefined): string {
  if (!orderId) return '';
  return String(orderId).trim().slice(-6).toUpperCase();
}

/**
 * Safely replaces `{orderId}` (or `#{orderId}` / `##{orderId}`) placeholders in
 * customizable templates without EVER producing double hashes (`##11BA60`).
 */
export function replaceOrderIdPlaceholder(
  template: string,
  orderId: string,
  options?: { boldHtml?: boolean }
): string {
  const shortId = formatOrderNumber(orderId);
  const replacement = options?.boldHtml ? `<strong>#${shortId}</strong>` : `#${shortId}`;
  return template
    .replace(/#+\s*\{orderId\}/g, replacement)
    .replace(/\{orderId\}/g, replacement)
    .replace(/#{2,}([A-Z0-9]{4,})/g, '#$1');
}
