import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ip = await getClientIp();
  const rl = await checkRateLimit(`newsletter_confirm_${ip}`, 10, 60);
  if (!rl.success) {
    return new NextResponse('Too many requests. Please wait a moment.', { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token');

  if (!token) {
    return new NextResponse('Missing token', { status: 400 });
  }

  try {
    const decoded = Buffer.from(token, 'base64').toString('utf-8');
    const [email, expiry, signature] = decoded.split('|');

    if (!email || !expiry || !signature) {
      return new NextResponse('Invalid token', { status: 400 });
    }

    if (Date.now() > parseInt(expiry, 10)) {
      return new NextResponse('Token expired', { status: 400 });
    }

    const secret =
      process.env.NEWSLETTER_SECRET ||
      process.env.NEXTAUTH_SECRET ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.CRON_SECRET ||
      process.env.DATABASE_URL;
    if (!secret) {
      console.error('[Newsletter Confirm] No secret key configured on server');
      return new NextResponse('Server configuration error', { status: 500 });
    }

    const payload = `${email}|${expiry}`;
    const expectedSignature = crypto.createHmac('sha256', secret).update(payload).digest('hex');

    const expectedBuffer = Buffer.from(expectedSignature, 'hex');
    const signatureBuffer = Buffer.from(signature, 'hex');

    if (
      expectedBuffer.length !== signatureBuffer.length ||
      !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)
    ) {
      return new NextResponse('Invalid signature', { status: 400 });
    }

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://frankhausgeraete.de';
    const cleanEmail = email.replace(/\s+/g, '').toLowerCase();

    // Atomically mark subscriber as confirmed in DB only once (idempotent across serverless instances).
    // Note: Admin notification and Welcome email were ALREADY sent once during initial submitNewsletter().
    // We intentionally do NOT send any duplicate Admin or Welcome email here when the link is clicked
    // or pre-scanned by corporate email security filters.
    const updated = await prisma.newsletterSubscriber
      .updateMany({
        where: {
          email: { equals: cleanEmail, mode: 'insensitive' },
          isConfirmed: false,
        },
        data: { isConfirmed: true, confirmedAt: new Date() },
      })
      .catch((err) => {
        console.error('[Newsletter Confirm] DB updateMany failed:', err);
        return { count: 0 };
      });

    // Edge case: if subscriber somehow wasn't recorded yet, create as confirmed without duplicate notifications
    if (updated.count === 0) {
      await prisma.newsletterSubscriber
        .upsert({
          where: { email: cleanEmail },
          update: {},
          create: { email: cleanEmail, isConfirmed: true, confirmedAt: new Date() },
        })
        .catch(() => { });
    }

    return NextResponse.redirect(`${baseUrl}/thank-you?newsletter=confirmed`);
  } catch (err) {
    console.error('Confirm newsletter error:', err);
    return new NextResponse('Internal server error', { status: 500 });
  }
}
