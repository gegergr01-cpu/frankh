import crypto from 'crypto';

function getProofSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.CRON_SECRET ||
    process.env.DATABASE_URL ||
    'frankhausgeraete-proof-fallback-secret'
  );
}

/**
 * Generates an HMAC-SHA256 token tied to a specific orderId so only the
 * customer who initiated the PayPal Direct Link checkout can upload proof
 * or poll its confirmation status.
 */
export function createOrderProofToken(orderId: string): string {
  return crypto
    .createHmac('sha256', getProofSecret())
    .update(`paypal_proof:${orderId}`)
    .digest('hex');
}

export function verifyOrderProofToken(orderId: string, token: string): boolean {
  if (!orderId || !token) return false;
  try {
    const expected = createOrderProofToken(orderId);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(token, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
