'use server';

import { getContactSettings } from './contactSettings';
import { getTranslations } from 'next-intl/server';
import { escapeHtml } from '@/lib/security';
import crypto from 'crypto';
import { SITE_URL } from '@/lib/site';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import prisma from '@/lib/prisma';

const ALREADY_SUBSCRIBED_DE_MSG =
  'Sie sind mit dieser E-Mail-Adresse bereits für unseren Newsletter angemeldet. Bitte loggen Sie sich in Ihr E-Mail-Postfach ein und überprüfen Sie Ihren Posteingang (auch im Spam-Ordner).';

export async function submitContactMessage(formData: FormData) {
  try {
    const ip = await getClientIp();
    const rateLimit = await checkRateLimit(`contact_${ip}`, 5, 600); // 5 messages per 10 minutes per IP
    if (!rateLimit.success) {
      return { error: 'Zu viele Anfragen. Bitte warten Sie einige Minuten, bevor Sie eine weitere Nachricht senden.' };
    }

    const name = String(formData.get('name') || '').trim();
    const email = String(formData.get('email') || '').trim();
    const phone = String(formData.get('phone') || '').trim();
    const subject = String(formData.get('subject') || '').trim();
    const message = String(formData.get('message') || '').trim();

    if (!name || !email || !message) {
      return { error: 'Bitte füllen Sie alle Pflichtfelder aus.' };
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return { error: 'Bitte geben Sie eine gültige E-Mail-Adresse ein.' };
    }

    // Limit field lengths to prevent abuse
    if (name.length > 200 || email.length > 254 || (subject && subject.length > 500) || message.length > 5000) {
      return { error: 'Ein oder mehrere Felder überschreiten die maximal zulässige Zeichenanzahl.' };
    }

    const contactSettings = await getContactSettings().catch(() => null);
    const configuredRecipient = contactSettings?.formRecipient?.trim();

    const { sendEmail, getAdminNotificationEmail } = await import('@/lib/mailer');
    const receiverEmail = configuredRecipient || await getAdminNotificationEmail();

    // Send email to the configured admin/receiver (HTML échappé)
    try {
      await sendEmail({
        to: receiverEmail,
        replyTo: email,
        subject: subject ? `[Kontaktformular] ${escapeHtml(subject)}` : `[Kontaktformular] Nachricht von ${escapeHtml(name)}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333; line-height: 1.5; padding: 20px;">
            <h2 style="color: #1a1a1a; margin-top: 0;">Neue Kontaktanfrage über frankhausgeraete.de</h2>
            <p><strong>Name:</strong> ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>
            ${phone ? `<p><strong>Telefon:</strong> ${escapeHtml(phone)}</p>` : ''}
            ${subject ? `<p><strong>Betreff:</strong> ${escapeHtml(subject)}</p>` : ''}
            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;"/>
            <p><strong>Nachricht:</strong><br/><br/>${escapeHtml(message).replace(/\n/g, '<br/>')}</p>
            <br/>
            <p style="color: #666; font-size: 13px;"><em>Antworten Sie direkt auf diese E-Mail, um mit dem Kunden Kontakt aufzunehmen.</em></p>
          </div>
        `,
      });
    } catch (emailErr) {
      console.error('[CONTACT] Failed to send email:', emailErr);
    }

    return { success: true, message: 'Ihre Nachricht wurde erfolgreich gesendet! Unser Team wird sich schnellstmöglich bei Ihnen melden.' };
  } catch (error) {
    console.error('Contact submission error:', error);
    return { error: 'Beim Senden Ihrer Nachricht ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut oder schreiben Sie an kontakt@frankhausgeraete.de.' };
  }
}

export async function submitNewsletter(formData: FormData) {
  try {
    const ip = await getClientIp();
    const rateLimit = await checkRateLimit(`newsletter_${ip}`, 5, 3600); // 5 subscriptions per hour per IP
    if (!rateLimit.success) {
      return { error: 'Zu viele Anfragen. Bitte versuchen Sie es später erneut.' };
    }

    const email = String(formData.get('email') || '').replace(/\s+/g, '').toLowerCase();

    if (!email) {
      return { error: 'Bitte geben Sie eine gültige E-Mail-Adresse ein.' };
    }

    // Validation format email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email) || email.length > 254) {
      return { error: 'Ungültige E-Mail-Adresse.' };
    }

    // Check if this email has already been used to subscribe to the newsletter (case-insensitive)
    // If already subscribed: NEVER send any email to the client or Admin!
    const existingSubscriber = await prisma.newsletterSubscriber.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });

    if (existingSubscriber) {
      return {
        alreadySubscribed: true,
        error: ALREADY_SUBSCRIBED_DE_MSG,
      };
    }

    // Persist subscriber atomically BEFORE sending any emails (race-condition safe via unique email constraint)
    try {
      await prisma.newsletterSubscriber.create({
        data: { email },
      });
    } catch (dbErr: any) {
      if (dbErr?.code === 'P2002') {
        return {
          alreadySubscribed: true,
          error: ALREADY_SUBSCRIBED_DE_MSG,
        };
      }
      throw dbErr;
    }

    const secret = process.env.NEWSLETTER_SECRET || process.env.NEXTAUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.CRON_SECRET || process.env.DATABASE_URL;
    if (!secret) {
      console.error('[NEWSLETTER] Secret key not configured on server');
      return { error: 'Ein Server-Konfigurationsfehler ist aufgetreten.' };
    }
    const expiry = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
    const payload = `${email}|${expiry}`;
    const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const token = Buffer.from(`${payload}|${signature}`).toString('base64');
    const confirmUrl = `${SITE_URL}/api/newsletter/confirm?token=${encodeURIComponent(token)}`;

    try {
      const { sendEmail, sendAdminNewsletterNotification, sendNewsletterWelcomeEmail } = await import('@/lib/mailer');
      
      // Envio simultâneo e com await obrigatório para evitar terminação prematura em funções Serverless (Vercel)
      await Promise.allSettled([
        // 1. Notifica imediatamente o Administrador da nova subscrição
        sendAdminNewsletterNotification(email, ip),
        // 2. Envia o e-mail de boas-vindas com o cupão exclusivo de 10% (WELCOME10)
        sendNewsletterWelcomeEmail(email),
        // 3. Envia o e-mail de confirmação / opt-in
        sendEmail({
          to: email,
          subject: `Bitte bestätigen Sie Ihre Anmeldung zum Newsletter - FRANK HAUSGERÄTE`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333; line-height: 1.5; padding: 20px;">
              <h1 style="font-size: 22px; color: #1a1a1a; margin-top: 0; margin-bottom: 15px;">Bitte bestätigen Sie Ihre Newsletter-Anmeldung</h1>
              <p style="font-size: 14px; color: #333; margin-bottom: 20px;">Vielen Dank für Ihr Interesse am Newsletter von <strong>FRANK HAUSGERÄTE</strong>! Bitte klicken Sie auf die folgende Schaltfläche, um Ihre Anmeldung zu bestätigen:</p>
              <p style="text-align: center; margin: 30px 0;">
                <a href="${confirmUrl}" style="background-color: #dc2626; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Anmeldung bestätigen</a>
              </p>
              <p style="font-size: 12px; color: #666; margin-top: 25px;">Falls Sie diese Anmeldung nicht veranlasst haben, können Sie diese E-Mail einfach ignorieren.</p>
            </div>
          `,
        })
      ]);
    } catch (emailErr) {
      console.error('[NEWSLETTER] Failed to send newsletter emails:', emailErr);
    }

    return { success: true, message: 'Bitte überprüfen Sie Ihren Posteingang, um die Newsletter-Anmeldung zu bestätigen.' };
  } catch (error) {
    console.error('Newsletter submission error:', error);
    return { error: 'Beim Verarbeiten Ihrer Newsletter-Anmeldung ist ein Fehler aufgetreten.' };
  }
}
