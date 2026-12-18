'use server';

import prisma from '@/lib/prisma';
import { createClient } from '@/utils/supabase/server';
import { formatOrderNumber, replaceOrderIdPlaceholder } from '@/lib/orderNumber';
import {
  buildPayPalDirectPaymentUrl,
  DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL,
  DEFAULT_PAYPAL_DIRECT_MODAL_INFO,
  DEFAULT_PAYPAL_DIRECT_MODAL_TITLE,
  validatePayPalDirectLink,
} from '@/lib/paypal';
import { createOrderProofToken, verifyOrderProofToken } from '@/lib/paypalProofToken';
import { uploadBufferToR2 } from '@/lib/r2';
import { formatPriceNumber, defaultCurrencyOptions } from '@/lib/formatPrice';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import {
  getEligibleShippingMethods,
  isFreeShippingMethod,
  isStandardShippingMethod,
} from '@/lib/shipping';

const ALLOWED_PAYMENT_METHODS = ['STRIPE', 'PAYPAL', 'BANK_TRANSFER'] as const;
const MAX_CART_LINES = 50;
const MAX_QTY_PER_LINE = 999;

export async function validateCoupon(code: string, customerEmail?: string) {
  try {
    const ip = await getClientIp();
    const rl = await checkRateLimit(`coupon_${ip}`, 10, 60); // 10 attempts per minute
    if (!rl.success) {
      return { error: "Zu viele Gutschein-Prüfungen. Bitte warten Sie einen Moment." };
    }

    if (!code || typeof code !== 'string' || code.trim().length === 0 || code.length > 50) {
      return { error: "Ungültiger Gutscheincode." };
    }
    const cleanCode = code.trim().toUpperCase();
    const coupon = await prisma.coupon.findUnique({
      where: { code: cleanCode }
    });

    if (!coupon) {
      return { error: "Ungültiger Gutscheincode." };
    }

    if (!coupon.isActive) {
      return { error: "Dieser Gutscheincode ist nicht mehr aktiv." };
    }

    // Special verification for welcome voucher (single use per customer)
    if (cleanCode === 'WELCOME10' && customerEmail && customerEmail.includes('@')) {
      const normalizedEmail = customerEmail.trim().toLowerCase();
      const priorOrder = await prisma.order.findFirst({
        where: {
          OR: [
            { user: { email: normalizedEmail } },
            { destinationAddress: { contains: normalizedEmail } }
          ],
          destinationAddress: { contains: '"couponCode":"WELCOME10"' }
        }
      });
      if (priorOrder) {
        return { error: "Der Willkommensgutschein WELCOME10 wurde für diese E-Mail-Adresse bereits verwendet." };
      }
    }

    return { 
      success: true, 
      coupon: {
        code: coupon.code,
        type: coupon.type,
        value: coupon.value
      } 
    };
  } catch (error) {
    console.error("Coupon validation error:", error);
    return { error: "Fehler bei der Überprüfung des Gutscheincodes." };
  }
}


export async function processCheckout(
  formData: FormData,
  cartItems: any[],
  finalTotal: number,
  paymentMethod: string,
  options?: { stripeInline?: boolean }
) {
  try {
    const ip = await getClientIp();
    const rl = await checkRateLimit(`checkout_${ip}`, 10, 60); // 10 checkouts per min
    if (!rl.success) {
      return { error: "Zu viele Bestellanfragen. Bitte warten Sie einen Moment." };
    }

    const email = String(formData.get('email') || '').trim().toLowerCase();
    const firstName = formData.get('firstName') as string;
    const lastName = formData.get('lastName') as string;
    const country = formData.get('country') as string;
    const shippingMethodId = formData.get('shippingMethod') as string;
    const shipToDifferentAddress = formData.get('shipToDifferentAddress') === 'on';
    const shippingCountry = formData.get('shippingCountry') as string;
    
    const effectiveCountry = shipToDifferentAddress ? shippingCountry : country;

    // ===== INPUT VALIDATION (never trust the client) =====
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { error: "Bitte geben Sie eine gültige E-Mail-Adresse ein." };
    }

    if (!(ALLOWED_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      return { error: "Ungültige Zahlungsmethode." };
    }

    if (!Array.isArray(cartItems) || cartItems.length === 0) {
      return { error: "Ihr Warenkorb ist leer." };
    }
    if (cartItems.length > MAX_CART_LINES) {
      return { error: "Zu viele Artikel im Warenkorb." };
    }

    // Validate shippingMethodId is a valid UUID to prevent Prisma P2023 errors
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    for (const item of cartItems) {
      const qty = Number(item?.quantity);
      if (!item || typeof item.productId !== 'string' || !uuidRegex.test(item.productId)) {
        return { error: "Ungültiger Artikel im Warenkorb. Bitte aktualisieren Sie Ihren Warenkorb." };
      }
      // SECURITY: negative / fractional / huge quantities would alter the total
      if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
        return { error: "Ungültige Artikelmenge im Warenkorb." };
      }
      item.quantity = qty;
    }

    if (!shippingMethodId || !uuidRegex.test(shippingMethodId)) {
      return { error: "Ungültige Versandmethode. Bitte laden Sie die Seite neu." };
    }

    // Check that the selected payment method is enabled by the admin
    const paymentFlags = await prisma.setting.findMany({
      where: { key: { in: ['ENABLE_STRIPE', 'ENABLE_PAYPAL', 'ENABLE_BANK_TRANSFER'] } }
    });
    const flagMap = Object.fromEntries(paymentFlags.map(s => [s.key, s.value]));
    const flagKey = paymentMethod === 'BANK_TRANSFER' ? 'ENABLE_BANK_TRANSFER' : `ENABLE_${paymentMethod}`;
    if (flagMap[flagKey] === 'false') {
      return { error: "Diese Zahlungsmethode ist derzeit nicht verfügbar." };
    }

    const validZone = await prisma.shippingZone.findFirst({
      where: { name: effectiveCountry, isActive: true },
      include: { methods: { where: { isActive: true } } }
    });

    if (!validZone) {
      return { error: "Diese Versandzone wird derzeit nicht beliefert." };
    }

    let selectedShippingMethod = validZone.methods.find(m => m.id === shippingMethodId);
    if (!selectedShippingMethod) {
      return { error: "Ungültige Versandmethode." };
    }
    
    // ===== SERVER-SIDE PRICE VERIFICATION =====
    // Never trust client-provided prices. Fetch real prices from database.
    const productIds = [...new Set(cartItems.map((item: any) => item.productId as string))];
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds }, isDeleted: false },
      select: { id: true, price: true, title: true, images: true, variations: true },
    });
    const productMap = new Map(dbProducts.map(p => [p.id, p]));

    // Verify all products exist and recalculate total from DB prices
    let serverCartTotal = 0;
    const verifiedItems: any[] = [];
    for (const item of cartItems) {
      const dbProduct = productMap.get(item.productId);
      if (!dbProduct) {
        return { error: `Ein Artikel in Ihrem Warenkorb ist leider nicht mehr verfügbar. Bitte aktualisieren Sie Ihren Warenkorb.` };
      }

      let itemPrice = dbProduct.price;
      let itemImage = dbProduct.images?.[0] || '';

      // Check if item has a variation with a specific price
      if (item.variationId && Array.isArray(dbProduct.variations)) {
        const foundVar = (dbProduct.variations as any[]).find(
          (v: any) => v && String(v.id) === String(item.variationId)
        );
        if (foundVar) {
          if (foundVar.price) {
            const parsedVarPrice = parseFloat(String(foundVar.price));
            if (!isNaN(parsedVarPrice) && parsedVarPrice > 0) {
              itemPrice = parsedVarPrice;
            }
          }
          if (foundVar.image && typeof foundVar.image === 'string') {
            itemImage = foundVar.image;
          }
        }
      }

      serverCartTotal += itemPrice * item.quantity;
      verifiedItems.push({
        productId: dbProduct.id,
        quantity: item.quantity,
        price: itemPrice, // Use DB price or variation price, not client price
        title: dbProduct.title, // Use DB title, not client title
        image: itemImage,
        variationId: typeof item.variationId === 'string' ? item.variationId.slice(0, 100) : null,
        attributes: item.attributes && typeof item.attributes === 'object' ? item.attributes : null,
      });
    }

    // Apply coupon discount server-side if provided
    const couponCode = String(formData.get('couponCode') || '').trim().slice(0, 64);
    let discountAmount = 0;
    if (couponCode) {
      const cleanUpperCode = couponCode.toUpperCase();
      const coupon = await prisma.coupon.findUnique({
        where: { code: cleanUpperCode },
      });
      if (coupon && coupon.isActive) {
        // Enforce 1-time usage per customer for WELCOME10
        if (cleanUpperCode === 'WELCOME10') {
          const priorOrder = await prisma.order.findFirst({
            where: {
              OR: [
                { user: { email } },
                { destinationAddress: { contains: email } }
              ],
              destinationAddress: { contains: '"couponCode":"WELCOME10"' }
            }
          });
          if (priorOrder) {
            return { error: "Der Willkommensgutschein WELCOME10 gilt nur für die erste Bestellung und wurde für dieses Kundenkonto bereits eingelöst." };
          }
        }

        if (coupon.type === 'PERCENTAGE') {
          discountAmount = serverCartTotal * (coupon.value / 100);
        } else {
          discountAmount = Math.min(coupon.value, serverCartTotal);
        }
      }
    }

    const effectiveSubtotal = Math.max(0, serverCartTotal - discountAmount);
    if (selectedShippingMethod.minOrderAmount && effectiveSubtotal < selectedShippingMethod.minOrderAmount) {
      return { 
        error: `Die Versandmethode "${selectedShippingMethod.type}" erfordert einen Mindestbestellwert von ${selectedShippingMethod.minOrderAmount.toFixed(2)} €.` 
      };
    }

    // If free shipping is unlocked for this zone & subtotal, automatically upgrade standard paid shipping to free shipping
    const eligibleMethods = getEligibleShippingMethods(validZone.methods, effectiveSubtotal);
    const eligibleFreeMethod = eligibleMethods.find(m => isFreeShippingMethod(m));
    if (eligibleFreeMethod && isStandardShippingMethod(selectedShippingMethod)) {
      selectedShippingMethod = eligibleFreeMethod;
    }

    const shippingRate = selectedShippingMethod.rate;
    const serverTotal = effectiveSubtotal + shippingRate;
    // Round to 2 decimal places to avoid floating point issues
    const verifiedTotal = Math.round(serverTotal * 100) / 100;

    
    // Find or link user
    const supabase = await createClient();
    const { data: { user: authUser } } = await supabase.auth.getUser();

    let user = null;
    if (authUser) {
      user = await prisma.user.findUnique({ where: { id: authUser.id } });
      if (!user) {
        user = await prisma.user.create({
          data: {
            id: authUser.id,
            email: authUser.email || email,
            role: 'CUSTOMER',
          }
        });
      }
    } else {
      user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        user = await prisma.user.create({
          data: {
            email,
            role: 'CUSTOMER',
          }
        });
      }
    }

    const orderMetadata = {
      billing: {
        firstName,
        lastName,
        company: ((formData.get('companyName') as string) || (formData.get('company') as string) || '').trim(),
        nif: ((formData.get('nif') as string) || (formData.get('nipc') as string) || '').trim(),
        email,
        phone: formData.get('phone') as string,
        address1: formData.get('address1') as string,
        address2: formData.get('address2') as string,
        city: formData.get('city') as string,
        postalCode: formData.get('postalCode') as string,
        country: country
      },
      shipping: shipToDifferentAddress ? {
        firstName: formData.get('shippingFirstName') as string,
        lastName: formData.get('shippingLastName') as string,
        company: formData.get('shippingCompany') as string,
        phone: formData.get('shippingPhone') as string,
        address1: formData.get('shippingAddress1') as string,
        address2: formData.get('shippingAddress2') as string,
        city: formData.get('shippingCity') as string,
        postalCode: formData.get('shippingPostalCode') as string,
        country: shippingCountry
      } : null,
      shippingCost: shippingRate,
      shippingMethodName: selectedShippingMethod.type,
      subTotal: serverCartTotal,
      discount: discountAmount,
      couponCode: couponCode || null,
    };

    // Fetch settings once for currency and payment config
    const allSettings = await prisma.setting.findMany();
    const settingsMap = allSettings.reduce((acc, s) => ({ ...acc, [s.key]: s.value }), {} as Record<string, string>);
    const storeCurrencyCode = settingsMap.currency || 'EUR';
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://frankhausgeraete.de';

    const paypalMode = settingsMap.PAYPAL_MODE === 'DIRECT_LINK' ? 'DIRECT_LINK' : 'API';
    const isPayPalConfigured =
      paypalMode === 'DIRECT_LINK'
        ? validatePayPalDirectLink(settingsMap.PAYPAL_DIRECT_LINK).valid
        : Boolean(settingsMap.PAYPAL_CLIENT_ID && settingsMap.PAYPAL_SECRET);

    // Helper to determine the best active fallback payment method
    const getFallbackPayment = () => {
      if (settingsMap.ENABLE_BANK_TRANSFER !== 'false') return 'BANK_TRANSFER';
      if (settingsMap.ENABLE_STRIPE !== 'false' && settingsMap.STRIPE_SECRET_KEY && settingsMap.STRIPE_SECRET_KEY.startsWith('sk_')) return 'STRIPE';
      if (settingsMap.ENABLE_PAYPAL !== 'false' && isPayPalConfigured) return 'PAYPAL';
      return null;
    };

    // ===== PRE-VALIDATE PAYMENT GATEWAY CONFIGURATION BEFORE CREATING ORDER =====
    // If a gateway is missing credentials, do NOT create a ghost order in DB!
    if (paymentMethod === 'STRIPE') {
      const stripeSecretKey = (settingsMap['STRIPE_SECRET_KEY'] || '').trim();
      if (!stripeSecretKey || !stripeSecretKey.startsWith('sk_')) {
        // Trigger live supervision alert (email + in-app)
        const { sendAdminAlertEmail } = await import('@/lib/mailer');
        const { createNotification } = await import('@/lib/notifications');
        sendAdminAlertEmail({
          title: "Zahlungsversuch per Kreditkarte (Stripe nicht konfiguriert)",
          message: `Ein Kunde (${email}) hat versucht, eine Bestellung über ${verifiedTotal} € per Kredit-/Debitkarte zu bezahlen, aber Stripe ist im Adminbereich noch nicht eingerichtet.`,
          details: { Kunde: email, Betrag: `${verifiedTotal} €`, Land: effectiveCountry }
        }).catch(e => console.error('[Supervision Live] Email alert error:', e));

        createNotification({
          isAdmin: true,
          type: 'SYSTEM',
          message: JSON.stringify({
            key: 'gateway_not_configured',
            gateway: 'Stripe (Kreditkarte)',
            email,
            amount: `${verifiedTotal} €`
          }),
          link: '/admin/settings/payments'
        }).catch(e => console.error('[Supervision Live] Admin notif error:', e));

        return {
          error: "payment_unavailable",
          unavailableMethod: 'STRIPE',
          fallbackPaymentMethod: getFallbackPayment(),
        };
      }
    } else if (paymentMethod === 'PAYPAL') {
      if (!isPayPalConfigured) {
        // Trigger live supervision alert (email + in-app)
        const { sendAdminAlertEmail } = await import('@/lib/mailer');
        const { createNotification } = await import('@/lib/notifications');
        sendAdminAlertEmail({
          title: "Zahlungsversuch per PayPal (Nicht konfiguriert)",
          message: `Ein Kunde (${email}) hat versucht, eine Bestellung über ${verifiedTotal} € per PayPal zu bezahlen, aber PayPal ist im Adminbereich noch nicht eingerichtet.`,
          details: { Kunde: email, Betrag: `${verifiedTotal} €`, Land: effectiveCountry }
        }).catch(e => console.error('[Supervision Live] Email alert error:', e));

        createNotification({
          isAdmin: true,
          type: 'SYSTEM',
          message: JSON.stringify({
            key: 'gateway_not_configured',
            gateway: 'PayPal',
            email,
            amount: `${verifiedTotal} €`
          }),
          link: '/admin/settings/payments'
        }).catch(e => console.error('[Supervision Live] Admin notif error:', e));

        return {
          error: "payment_unavailable",
          unavailableMethod: 'PAYPAL',
          fallbackPaymentMethod: getFallbackPayment(),
        };
      }
    }

    if (paymentMethod === 'PAYPAL' && paypalMode === 'DIRECT_LINK') {
      (orderMetadata as any).paypalDirectMode = true;
      (orderMetadata as any).paypalDirectState = 'AWAITING_PAYMENT';
    }

    // Create the order with SERVER-VERIFIED total ONLY after confirming gateway validity
    const order = await prisma.order.create({
      data: {
        userId: user.id,
        total: verifiedTotal,
        paymentMethod: paymentMethod as any,
        status: 'PENDING',
        orderItems: {
          create: verifiedItems.map(item => ({
            productId: item.productId,
            quantity: item.quantity,
            price: item.price, // DB-verified price
            variationId: item.variationId || null,
            attributes: item.attributes || null
          }))
        },
        destinationAddress: JSON.stringify(orderMetadata)
      }
    });

    // ===== PAYMENT METHOD HANDLING =====
    if (paymentMethod === 'STRIPE') {
      const stripeSecretKey = (settingsMap['STRIPE_SECRET_KEY'] || '').trim();
      try {
        const { default: Stripe } = await import('stripe');
        const stripe = new Stripe(stripeSecretKey);
        const currency = storeCurrencyCode.toLowerCase();

        // Inline Stripe Elements flow (PaymentIntent directly inside /checkout)
        if (options?.stripeInline) {
          const amountCents = Math.round(verifiedTotal * 100);
          const paymentIntent = await stripe.paymentIntents.create({
            amount: amountCents,
            currency,
            payment_method_types: ['card'],
            receipt_email: email || user.email,
            description: `Bestellung #${formatOrderNumber(order.id)}`,
            metadata: {
              orderId: order.id,
              customerEmail: email || user.email,
            },
          });

          await prisma.order.update({
            where: { id: order.id },
            data: { stripeSessionId: paymentIntent.id },
          });

          return {
            success: true,
            orderId: order.id,
            clientSecret: paymentIntent.client_secret,
            paymentIntentId: paymentIntent.id,
          };
        }

        // Hosted Stripe Checkout fallback flow
        const lineItems: any[] = verifiedItems.map(item => ({
          price_data: {
            currency,
            product_data: {
              name: item.title,
              images: item.image && /^https:\/\//.test(item.image) ? [item.image] : [],
            },
            unit_amount: Math.round(item.price * 100),
          },
          quantity: item.quantity,
        }));

        // Charge shipping (amount paid == order total)
        if (shippingRate > 0) {
          lineItems.push({
            price_data: {
              currency,
              product_data: { name: `Versand (${selectedShippingMethod.type})` },
              unit_amount: Math.round(shippingRate * 100),
            },
            quantity: 1,
          });
        }

        // Apply the server-verified coupon discount on Stripe as well
        let discounts: any[] | undefined;
        const discountCents = Math.round(discountAmount * 100);
        if (discountCents > 0) {
          const stripeCoupon = await stripe.coupons.create({
            amount_off: discountCents,
            currency,
            duration: 'once',
            max_redemptions: 1,
            name: couponCode ? `Gutschein ${couponCode.toUpperCase()}` : 'Rabatt',
          });
          discounts = [{ coupon: stripeCoupon.id }];
        }

        const session = await stripe.checkout.sessions.create({
          payment_method_types: ['card'],
          line_items: lineItems,
          ...(discounts ? { discounts } : {}),
          mode: 'payment',
          success_url: `${baseUrl}/checkout/success?orderId=${order.id}`,
          cancel_url: `${baseUrl}/checkout?error=stripe_cancelled&method=STRIPE`,
          client_reference_id: order.id,
          customer_email: user.email,
        });

        await prisma.order.update({
          where: { id: order.id },
          data: { stripeSessionId: session.id }
        });

        return { success: true, orderId: order.id, redirectUrl: session.url };
      } catch (stripeErr: any) {
        console.error("Stripe payment error:", stripeErr);
        return {
          error: "payment_unavailable",
          unavailableMethod: 'STRIPE',
          fallbackPaymentMethod: getFallbackPayment(),
        };
      }
    } 
    else if (paymentMethod === 'PAYPAL') {
      // Option 2: PayPal Direct Payment Link (modal + server-verified PENDING order)
      if (paypalMode === 'DIRECT_LINK') {
        const appendAmount = settingsMap['PAYPAL_DIRECT_APPEND_AMOUNT'] !== 'false';
        const directUrl = buildPayPalDirectPaymentUrl(
          settingsMap['PAYPAL_DIRECT_LINK'],
          verifiedTotal,
          storeCurrencyCode,
          appendAmount
        );

        if (!directUrl) {
          return {
            error: "payment_unavailable",
            unavailableMethod: 'PAYPAL',
            fallbackPaymentMethod: getFallbackPayment(),
          };
        }

        const currencyOptions = {
          currencySymbol: settingsMap.currencySymbol || defaultCurrencyOptions.currencySymbol,
          currencyPosition: (settingsMap.currencyPosition as any) || defaultCurrencyOptions.currencyPosition,
          thousandSeparator: settingsMap.thousandSeparator !== undefined ? settingsMap.thousandSeparator : defaultCurrencyOptions.thousandSeparator,
          decimalSeparator: settingsMap.decimalSeparator || defaultCurrencyOptions.decimalSeparator,
          taxIncludedInPrice: settingsMap.TAX_INCLUDED_IN_PRICE === 'true',
          defaultVatRate: Number(settingsMap.DEFAULT_VAT_RATE) || 19,
        };
        const formattedTotal = formatPriceNumber(verifiedTotal, currencyOptions);
        const shortOrderNo = formatOrderNumber(order.id);
        const modalTitle = (settingsMap['PAYPAL_DIRECT_MODAL_TITLE'] || '').trim() || DEFAULT_PAYPAL_DIRECT_MODAL_TITLE;
        const rawModalInfo = (settingsMap['PAYPAL_DIRECT_MODAL_INFO'] || '').trim() || DEFAULT_PAYPAL_DIRECT_MODAL_INFO;
        const renderedModalInfo = replaceOrderIdPlaceholder(rawModalInfo, order.id)
          .replace(/\{total\}/g, formattedTotal);
        const buttonLabel = (settingsMap['PAYPAL_DIRECT_BUTTON_LABEL'] || '').trim() || DEFAULT_PAYPAL_DIRECT_BUTTON_LABEL;
        const proofToken = createOrderProofToken(order.id);

        // Do NOT finalize/confirm the order yet!
        // The order stays PENDING (AWAITING_PAYMENT) until EITHER:
        //  - Option 1: Customer uploads payment proof (submitPayPalPaymentProof)
        //  - Option 2: Admin verifies receipt on PayPal and clicks Confirm in /admin/orders/[id]
        // Notify Admin right away so they can watch for the incoming PayPal payment & confirm via Option 2.
        try {
          const { sendAdminAlertEmail } = await import('@/lib/mailer');
          const { createNotification } = await import('@/lib/notifications');
          const customerFullName = `${firstName || ''} ${lastName || ''}`.trim() || email;
          await Promise.allSettled([
            sendAdminAlertEmail({
              title: `⏳ Neue PayPal-Bestellung #${shortOrderNo} wartet auf Zahlung`,
              message: `Der Kunde ${customerFullName} (${email}) hat eine Bestellung über ${formattedTotal} per PayPal-Direktlink ausgelöst. Die Bestellung ist noch NICHT bestätigt und wartet auf einen Zahlungsnachweis des Kunden oder Ihre manuelle Zahlungsbestätigung im Adminbereich: ${baseUrl}/admin/orders/${order.id}`,
              details: {
                Bestellnummer: `#${shortOrderNo}`,
                Kunde: `${customerFullName} (${email})`,
                Betrag: formattedTotal,
                Status: 'Ausstehend (Wartet auf PayPal-Zahlung)',
              },
            }),
            createNotification({
              isAdmin: true,
              type: 'ORDER',
              message: JSON.stringify({
                key: 'new_order_from',
                name: `${customerFullName} (PayPal wartend)`,
                amount: formattedTotal,
              }),
              link: `/admin/orders/${order.id}`,
            }),
          ]);
        } catch (notifyErr) {
          console.error('[PayPal Direct] Admin pending notification failed:', notifyErr);
        }

        return {
          success: true,
          orderId: order.id,
          orderNumber: shortOrderNo,
          directPaypal: {
            orderId: order.id,
            orderNumber: shortOrderNo,
            proofToken,
            url: directUrl,
            total: verifiedTotal,
            formattedTotal,
            modalTitle,
            modalInfo: renderedModalInfo,
            buttonLabel,
            successUrl: `/checkout/success?orderId=${order.id}`,
          },
        };
      }

      // Option 1: PayPal REST API v2
      const paypalClientId = settingsMap['PAYPAL_CLIENT_ID'];
      const paypalSecret = settingsMap['PAYPAL_SECRET'];
      
      const auth = Buffer.from(`${paypalClientId}:${paypalSecret}`).toString('base64');
      const tokenRes = await fetch('https://api-m.paypal.com/v1/oauth2/token', {
        method: 'POST',
        body: 'grant_type=client_credentials',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      });
      
      const tokenData = await tokenRes.json();
      if (!tokenData.access_token) {
        return {
          error: "payment_unavailable",
          unavailableMethod: 'PAYPAL',
          fallbackPaymentMethod: getFallbackPayment(),
        };
      }

      const orderRes = await fetch('https://api-m.paypal.com/v2/checkout/orders', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [{
            reference_id: order.id,
            amount: {
              currency_code: storeCurrencyCode,
              value: verifiedTotal.toFixed(2)
            }
          }],
          application_context: {
            return_url: `${baseUrl}/api/paypal/capture?orderId=${order.id}`,
            cancel_url: `${baseUrl}/checkout?error=paypal_cancelled&method=PAYPAL`
          }
        })
      });
      
      const orderData = await orderRes.json();
      const approveLink = orderData.links?.find((l: any) => l.rel === 'approve');
      
      if (approveLink) {
        return { success: true, orderId: order.id, redirectUrl: approveLink.href };
      } else {
        return {
          error: "payment_unavailable",
          unavailableMethod: 'PAYPAL',
          fallbackPaymentMethod: getFallbackPayment(),
        };
      }
    } 
    else {
      // BANK_TRANSFER — Finalize immediately (no online payment to confirm)
      const { finalizeOrder } = await import('@/lib/orderFinalizer');
      await finalizeOrder(order.id).catch(e => console.error('Bank transfer finalization failed', e));
      
      return { success: true, orderId: order.id, redirectUrl: '/checkout/success?orderId=' + order.id };
    }

  } catch (error: any) {
    console.error("Checkout error:", error);
    return { error: "Bei der Bearbeitung Ihrer Bestellung ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut." };
  }
}

/**
 * Verifies a Stripe PaymentIntent server-side after inline Elements confirmation,
 * atomically marks the order as PAID, and runs finalizeOrder (emails, stock, notifications).
 */
export async function confirmStripePaymentIntent(orderId: string, paymentIntentId: string) {
  try {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!orderId || !uuidRegex.test(orderId) || !paymentIntentId || !paymentIntentId.startsWith('pi_')) {
      return { error: "Ungültige Zahlungsreferenz." };
    }

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      return { error: "Bestellung nicht gefunden." };
    }

    // Already paid (e.g. webhook beat client redirect)
    if (order.status === 'PAID') {
      return { success: true, orderId: order.id };
    }

    if (order.stripeSessionId && order.stripeSessionId !== paymentIntentId) {
      return { error: "Zahlungsreferenz stimmt nicht mit der Bestellung überein." };
    }

    const [stripeSecretSetting, currencySetting] = await Promise.all([
      prisma.setting.findUnique({ where: { key: 'STRIPE_SECRET_KEY' } }),
      prisma.setting.findUnique({ where: { key: 'currency' } }),
    ]);

    const stripeSecretKey = (stripeSecretSetting?.value || '').trim();
    if (!stripeSecretKey || !stripeSecretKey.startsWith('sk_')) {
      return { error: "Stripe ist nicht konfiguriert." };
    }

    const { default: Stripe } = await import('stripe');
    const stripe = new Stripe(stripeSecretKey);
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

    if (paymentIntent.status !== 'succeeded') {
      return { error: "Die Zahlung wurde noch nicht bestätigt." };
    }

    if (paymentIntent.metadata?.orderId && paymentIntent.metadata.orderId !== order.id) {
      return { error: "Bestellzuordnung ungültig." };
    }

    const expectedCurrency = (currencySetting?.value || 'EUR').toLowerCase();
    if (paymentIntent.currency && paymentIntent.currency.toLowerCase() !== expectedCurrency) {
      return { error: "Währung stimmt nicht überein." };
    }

    const expectedCents = Math.round(order.total * 100);
    if (typeof paymentIntent.amount_received === 'number' && paymentIntent.amount_received < expectedCents - 2) {
      return { error: "Bezahlter Betrag stimmt nicht überein." };
    }

    // Atomic idempotent transition PENDING -> PAID
    const updated = await prisma.order.updateMany({
      where: { id: order.id, status: 'PENDING' },
      data: { status: 'PAID', stripeSessionId: paymentIntent.id },
    });

    if (updated.count === 1) {
      const { finalizeOrder } = await import('@/lib/orderFinalizer');
      await finalizeOrder(order.id);
    }

    return { success: true, orderId: order.id };
  } catch (error: any) {
    console.error("[confirmStripePaymentIntent] Error:", error);
    return { error: "Fehler bei der Zahlungsbestätigung. Bitte kontaktieren Sie den Support." };
  }
}

/**
 * Option 1: Customer uploads payment proof (screenshot or PDF) for a PayPal Direct Link order.
 * Uploads securely to Cloudflare R2, validates the order, notifies Admin with the proof link,
 * and triggers order finalization (confirmation email + PDF invoice + stock decrement).
 */
export async function submitPayPalPaymentProof(formData: FormData) {
  try {
    const ip = await getClientIp();
    const rl = await checkRateLimit(`paypal_proof_${ip}`, 10, 600);
    if (!rl.success) {
      return { error: 'Zu viele Anfragen. Bitte warten Sie einen Moment.' };
    }

    const orderId = String(formData.get('orderId') || '').trim();
    const proofToken = String(formData.get('proofToken') || '').trim();
    const referenceNote = String(formData.get('referenceNote') || '').trim().slice(0, 300);
    const file = formData.get('file') as File | null;

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!orderId || !uuidRegex.test(orderId) || !verifyOrderProofToken(orderId, proofToken)) {
      return { error: 'Ungültige oder abgelaufene Bestellreferenz.' };
    }

    if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
      return { error: 'Bitte wählen Sie einen Zahlungsnachweis (Screenshot oder PDF) aus.' };
    }

    const ALLOWED_PROOF_MIMES = new Set([
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
    if (!ALLOWED_PROOF_MIMES.has(file.type)) {
      return { error: 'Nur Bilder (JPG, PNG, WebP) oder PDF-Dateien sind als Zahlungsnachweis erlaubt.' };
    }

    if (file.size > 10 * 1024 * 1024) {
      return { error: 'Die Datei ist zu groß (max. 10 MB).' };
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { user: true },
    });

    if (!order || order.paymentMethod !== 'PAYPAL') {
      return { error: 'Bestellung nicht gefunden.' };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const proofUrl = await uploadBufferToR2(buffer, {
      folder: 'payment-proofs',
      filename: `proof-${formatOrderNumber(order.id)}-${file.name}`,
      contentType: file.type,
      optimizeImage: file.type !== 'application/pdf',
    });

    let metadata: Record<string, any> = {};
    if (order.destinationAddress) {
      try {
        const parsed = JSON.parse(order.destinationAddress);
        if (parsed && typeof parsed === 'object') metadata = parsed;
      } catch {
        // ignore
      }
    }

    metadata.paypalDirectMode = true;
    metadata.paypalDirectState = order.status === 'PAID' ? 'ADMIN_CONFIRMED' : 'PROOF_SUBMITTED';
    metadata.paymentProofUrl = proofUrl;
    metadata.paymentProofFileName = file.name;
    metadata.paymentProofNote = referenceNote || undefined;
    metadata.paymentProofSubmittedAt = new Date().toISOString();

    const nextStatus = order.status === 'PENDING' ? 'PROCESSING' : order.status;

    await prisma.order.update({
      where: { id: order.id },
      data: {
        status: nextStatus as any,
        destinationAddress: JSON.stringify(metadata),
      },
    });

    // Finalize order (idempotent: sends official confirmation email + PDF invoice + decrements stock once)
    const { finalizeOrder } = await import('@/lib/orderFinalizer');
    await finalizeOrder(order.id).catch((e) =>
      console.error('[submitPayPalPaymentProof] finalizeOrder failed:', e)
    );

    // Send dedicated Admin alert with direct clickable link to the uploaded proof
    try {
      const { sendAdminAlertEmail } = await import('@/lib/mailer');
      const shortOrderNo = formatOrderNumber(order.id);
      const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://frankhausgeraete.de';
      const customerName = metadata?.billing
        ? `${metadata.billing.firstName || ''} ${metadata.billing.lastName || ''}`.trim()
        : order.user?.email || 'Kunde';

      await sendAdminAlertEmail({
        title: `📎 PayPal-Zahlungsnachweis hochgeladen — Bestellung #${shortOrderNo}`,
        message: `Der Kunde ${customerName} hat soeben einen Zahlungsnachweis für Bestellung #${shortOrderNo} hochgeladen. Nachweis direkt ansehen: ${proofUrl} — Bestellung im Admin prüfen: ${baseUrl}/admin/orders/${order.id}`,
        details: {
          Bestellnummer: `#${shortOrderNo}`,
          Kunde: customerName,
          Betrag: `${order.total.toFixed(2)} €`,
          Nachweis: proofUrl,
          ...(referenceNote ? { Hinweis: referenceNote } : {}),
        },
      });
    } catch (err) {
      console.error('[submitPayPalPaymentProof] Admin proof alert failed:', err);
    }

    return {
      success: true,
      orderId: order.id,
      proofUrl,
      status: nextStatus,
    };
  } catch (error: any) {
    console.error('[submitPayPalPaymentProof] Error:', error);
    return { error: 'Fehler beim Hochladen des Zahlungsnachweises. Bitte versuchen Sie es erneut.' };
  }
}

/**
 * Option 2 (Live Polling): Lets the waiting PayPal checkout modal check whether the
 * Admin has already confirmed receipt of the PayPal payment (or proof was submitted).
 */
export async function checkPayPalDirectOrderStatus(orderId: string, proofToken: string) {
  try {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!orderId || !uuidRegex.test(orderId) || !verifyOrderProofToken(orderId, proofToken)) {
      return { confirmed: false, error: 'invalid_token' };
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true, destinationAddress: true },
    });

    if (!order) {
      return { confirmed: false, error: 'not_found' };
    }

    let meta: Record<string, any> = {};
    if (order.destinationAddress) {
      try {
        const parsed = JSON.parse(order.destinationAddress);
        if (parsed && typeof parsed === 'object') meta = parsed;
      } catch {
        // ignore
      }
    }

    const confirmed =
      order.status === 'PAID' ||
      order.status === 'PROCESSING' ||
      order.status === 'SHIPPED' ||
      order.status === 'DELIVERED' ||
      meta.paypalDirectState === 'PROOF_SUBMITTED' ||
      meta.paypalDirectState === 'ADMIN_CONFIRMED';

    return {
      confirmed,
      status: order.status,
      paypalDirectState: meta.paypalDirectState || 'AWAITING_PAYMENT',
      paymentProofUrl: meta.paymentProofUrl || null,
    };
  } catch {
    return { confirmed: false };
  }
}
