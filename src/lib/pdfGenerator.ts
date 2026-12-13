import PDFDocument from 'pdfkit';
import prisma from '@/lib/prisma';
import { formatOrderNumber } from '@/lib/orderNumber';
import { resolveStoreLogoForPdf } from '@/lib/pdfLogo';

// Format currency according to German locale (de-DE)
const formatPrice = (price: number) => {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(price);
};

// Format date in German (de-DE)
const formatDate = (date: Date) => {
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' }).format(date);
};

const formatPaymentMethod = (method: string) => {
  switch (method?.toUpperCase()) {
    case 'BANK_TRANSFER':
      return 'Banküberweisung (Vorkasse)';
    case 'STRIPE':
      return 'Kreditkarte / Debitkarte';
    case 'PAYPAL':
      return 'PayPal';
    default:
      return method || 'N/A';
  }
};

export async function generateInvoicePDF(order: any): Promise<Buffer> {
  let storeName = 'FRANK HAUSGERÄTE';
  let companyName = 'Frank Hausgeräte e. K.';
  let companyAddress = 'Wildbader Straße 51, 75394 Oberreichenbach, Deutschland';
  let companyEmail = 'kontakt@frankhausgeraete.de';

  const [logoBuffer, settingsDb] = await Promise.all([
    resolveStoreLogoForPdf(),
    prisma.setting
      .findMany({
        where: {
          key: {
            in: [
              'STORE_NAME',
              'NEXT_PUBLIC_STORE_NAME',
              'BANK_TRANSFER_ACCOUNT_HOLDER',
              'CONTACT_ADDRESS',
              'FOOTER_ADDRESS_1',
              'CONTACT_EMAIL_DISPLAY',
              'FOOTER_SUPPORT_EMAIL',
            ],
          },
        },
      })
      .catch(() => []),
  ]);

  const sMap = settingsDb.reduce(
    (acc, s) => ({ ...acc, [s.key]: s.value }),
    {} as Record<string, string>
  );

  if (sMap.STORE_NAME) storeName = sMap.STORE_NAME;
  else if (sMap.NEXT_PUBLIC_STORE_NAME) storeName = sMap.NEXT_PUBLIC_STORE_NAME;

  if (sMap.BANK_TRANSFER_ACCOUNT_HOLDER) companyName = sMap.BANK_TRANSFER_ACCOUNT_HOLDER;

  if (sMap.CONTACT_ADDRESS) companyAddress = sMap.CONTACT_ADDRESS;
  else if (sMap.FOOTER_ADDRESS_1) companyAddress = sMap.FOOTER_ADDRESS_1;

  if (sMap.CONTACT_EMAIL_DISPLAY) companyEmail = sMap.CONTACT_EMAIL_DISPLAY;
  else if (sMap.FOOTER_SUPPORT_EMAIL) companyEmail = sMap.FOOTER_SUPPORT_EMAIL;

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      // Customer details extraction (only keep genuinely filled values)
      let customerCompany = '';
      let customerName = '';
      let customerEmail = (order.user?.email || '').trim();
      let customerPhone = '';
      let customerNif = '';
      let customerAddress = '';
      let shippingCost = 0;

      if (order.destinationAddress) {
        try {
          const metadata =
            typeof order.destinationAddress === 'string'
              ? JSON.parse(order.destinationAddress)
              : order.destinationAddress;

          const billing = metadata?.billing || metadata?.shipping;
          if (billing) {
            customerCompany = String(billing.company || '').trim();
            customerName = `${billing.firstName || ''} ${billing.lastName || ''}`.trim();
            if (billing.email && String(billing.email).trim()) {
              customerEmail = String(billing.email).trim();
            }
            customerPhone = String(billing.phone || '').trim();
            const rawNif = String(billing.nif || billing.taxId || metadata?.nif || '').trim();
            if (rawNif && rawNif.toLowerCase() !== 'nicht angegeben') {
              customerNif = rawNif;
            }
            const street = [billing.address1, billing.address2, billing.address]
              .map((s) => String(s || '').trim())
              .filter(Boolean)
              .join(', ');
            const cityPostal = [billing.postalCode || billing.zipCode, billing.city]
              .map((s) => String(s || '').trim())
              .filter(Boolean)
              .join(' ');
            const country = String(billing.country || '').trim();
            customerAddress = [street, cityPostal, country].filter(Boolean).join(', ').trim();
          }

          if (typeof metadata?.shippingCost === 'number') {
            shippingCost = metadata.shippingCost;
          }
        } catch {
          // ignore
        }
      }

      // Render document parts matching clean layout:
      // Logo top-left, Issuer top-right, RECHNUNG below logo on left
      generateHeader(doc, logoBuffer, storeName, companyName, companyAddress, companyEmail);
      const afterCustomerHrY = generateCustomerInformation(
        doc,
        order,
        customerCompany,
        customerName,
        customerEmail,
        customerPhone,
        customerNif,
        customerAddress
      );
      generateInvoiceTable(doc, order, shippingCost, afterCustomerHrY + 22);
      generateFooter(doc, companyEmail);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function generateHeader(
  doc: typeof PDFDocument,
  logoBuffer: Buffer | null,
  storeName: string,
  companyName: string,
  companyAddress: string,
  companyEmail: string
) {
  const headerTop = 38;

  // Top-left: Store Logo
  if (logoBuffer) {
    try {
      doc.image(logoBuffer, 50, headerTop, { fit: [148, 52] });
    } catch {
      doc
        .fillColor('#ea580c')
        .fontSize(18)
        .font('Helvetica-Bold')
        .text(storeName, 50, headerTop + 12);
    }
  } else {
    doc
      .fillColor('#ea580c')
      .fontSize(18)
      .font('Helvetica-Bold')
      .text(storeName, 50, headerTop + 12);
  }

  // Top-right: Company contact block
  let rightY = headerTop;
  doc
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .fillColor('#1e293b')
    .text(companyName, 260, rightY, { width: 290, align: 'right' });
  rightY += 13;

  doc.font('Helvetica').fontSize(8.5).fillColor('#64748b');

  // Split street & postal/city neatly onto 2 lines when separated by comma
  const firstComma = companyAddress.indexOf(',');
  if (firstComma > 0) {
    const line1 = companyAddress.slice(0, firstComma + 1).trim();
    const line2 = companyAddress.slice(firstComma + 1).trim();
    doc.text(line1, 260, rightY, { width: 290, align: 'right' });
    rightY += 12;
    if (line2) {
      doc.text(line2, 260, rightY, { width: 290, align: 'right' });
      rightY += 12;
    }
  } else if (companyAddress) {
    doc.text(companyAddress, 260, rightY, { width: 290, align: 'right' });
    rightY += doc.heightOfString(companyAddress, { width: 290 }) + 2;
  }

  doc.text(`E-Mail: ${companyEmail}`, 260, rightY, { width: 290, align: 'right' });
  rightY += 12;
  doc.text('www.frankhausgeraete.de', 260, rightY, { width: 290, align: 'right' });

  // Below logo on the LEFT: RECHNUNG heading
  doc
    .fillColor('#1e293b')
    .font('Helvetica-Bold')
    .fontSize(22)
    .text('RECHNUNG', 50, 104);
}

function generateCustomerInformation(
  doc: typeof PDFDocument,
  order: any,
  customerCompany: string,
  customerName: string,
  customerEmail: string,
  customerPhone: string,
  customerNif: string,
  customerAddress: string
): number {
  const sectionTitleY = 148;
  doc
    .fillColor('#1e293b')
    .font('Helvetica-Bold')
    .fontSize(13.5)
    .text('Bestell- & Rechnungsdaten', 50, sectionTitleY);

  generateHr(doc, sectionTitleY + 18);

  const infoTop = sectionTitleY + 30;
  const orderNo = formatOrderNumber(order.id);

  // Left Column: Order details
  doc
    .fontSize(9)
    .font('Helvetica')
    .fillColor('#64748b')
    .text('Rechnung Nr.:', 50, infoTop)
    .font('Helvetica-Bold')
    .fillColor('#1e293b')
    .text(`RE-${orderNo}`, 150, infoTop)

    .font('Helvetica')
    .fillColor('#64748b')
    .text('Rechnungsdatum:', 50, infoTop + 15)
    .font('Helvetica')
    .fillColor('#1e293b')
    .text(formatDate(new Date(order.createdAt)), 150, infoTop + 15)

    .font('Helvetica')
    .fillColor('#64748b')
    .text('Zahlungsart:', 50, infoTop + 30)
    .font('Helvetica-Bold')
    .fillColor('#ea580c')
    .text(formatPaymentMethod(order.paymentMethod), 150, infoTop + 30)

    .font('Helvetica')
    .fillColor('#64748b')
    .text('Bestellstatus:', 50, infoTop + 45)
    .font('Helvetica')
    .fillColor('#1e293b')
    .text(
      order.status === 'PAID'
        ? 'Bezahlt'
        : order.status === 'SHIPPED'
          ? 'Versendet'
          : order.status === 'PROCESSING'
            ? 'In Bearbeitung'
            : 'Ausstehend',
      150,
      infoTop + 45
    );

  const leftBottomY = infoTop + 60;

  // Right Column: Client details — ONLY render fields actually filled by the customer
  doc
    .font('Helvetica-Bold')
    .fillColor('#64748b')
    .fontSize(9)
    .text('Rechnungsempfänger:', 320, infoTop);

  let rightY = infoTop + 14;

  if (customerCompany) {
    doc.font('Helvetica-Bold').fillColor('#1e293b').fontSize(9.5)
      .text(customerCompany, 320, rightY, { width: 230 });
    rightY += doc.heightOfString(customerCompany, { width: 230 }) + 2;
  }

  if (customerName) {
    doc
      .font(customerCompany ? 'Helvetica' : 'Helvetica-Bold')
      .fillColor('#1e293b')
      .fontSize(customerCompany ? 9 : 10)
      .text(customerName, 320, rightY, { width: 230 });
    rightY += doc.heightOfString(customerName, { width: 230 }) + 2;
  }

  doc.font('Helvetica').fontSize(9).fillColor('#334155');

  if (customerNif) {
    doc.text(`USt-IdNr. / Steuer-Nr.: ${customerNif}`, 320, rightY, { width: 230 });
    rightY += 13;
  }

  if (customerEmail) {
    doc.text(`E-Mail: ${customerEmail}`, 320, rightY, { width: 230 });
    rightY += 13;
  }

  if (customerPhone) {
    doc.text(`Telefon: ${customerPhone}`, 320, rightY, { width: 230 });
    rightY += 13;
  }

  if (customerAddress) {
    doc.text(customerAddress, 320, rightY, { width: 230 });
    rightY += doc.heightOfString(customerAddress, { width: 230 }) + 2;
  }

  const hrY = Math.max(leftBottomY, rightY) + 12;
  generateHr(doc, hrY);
  return hrY;
}

function generateInvoiceTable(
  doc: typeof PDFDocument,
  order: any,
  shippingCost: number,
  invoiceTableTop: number
) {
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e293b');
  generateTableRow(
    doc,
    invoiceTableTop,
    'Artikel / Beschreibung',
    'Menge',
    'Einzelpreis',
    'Gesamt'
  );
  generateHr(doc, invoiceTableTop + 18);
  doc.font('Helvetica').fontSize(9).fillColor('#334155');

  let position = invoiceTableTop + 26;

  if (order.orderItems && order.orderItems.length > 0) {
    for (let i = 0; i < order.orderItems.length; i++) {
      const item = order.orderItems[i];
      const title = item.product?.title || 'Artikel';
      const quantity = item.quantity;
      const price = item.price;
      const lineTotal = quantity * price;

      generateTableRow(
        doc,
        position,
        title.length > 52 ? title.substring(0, 52) + '...' : title,
        quantity.toString(),
        formatPrice(price),
        formatPrice(lineTotal)
      );

      generateHr(doc, position + 18);
      position += 26;
    }
  }

  // Calculate totals & tax
  const subTotal =
    order.orderItems?.reduce((sum: number, it: any) => sum + it.price * it.quantity, 0) ||
    order.total;

  // Clean, single-line shipping display — never wraps or overlaps MwSt.
  const shippingLabel = shippingCost === 0 ? 'Kostenlos' : formatPrice(shippingCost);

  // Approximate MwSt portion for informational breakdown (19% German standard)
  const mwstRate = 0.19;
  const baseNetto = order.total / (1 + mwstRate);
  const mwstBetrag = order.total - baseNetto;

  let totalsY = position + 15;

  doc.font('Helvetica').fontSize(9).fillColor('#64748b');
  doc.text('Zwischensumme:', 330, totalsY, { width: 110, align: 'right' });
  doc.font('Helvetica').fillColor('#1e293b').text(formatPrice(subTotal), 450, totalsY, { width: 100, align: 'right', lineBreak: false });

  totalsY += 16;
  doc.font('Helvetica').fillColor('#64748b').text('Versandkosten:', 330, totalsY, { width: 110, align: 'right' });
  doc.font('Helvetica').fillColor('#1e293b').text(shippingLabel, 450, totalsY, { width: 100, align: 'right', lineBreak: false });

  totalsY += 16;
  doc.font('Helvetica').fillColor('#64748b').text('Inkl. 19% MwSt.:', 330, totalsY, { width: 110, align: 'right' });
  doc.font('Helvetica').fillColor('#1e293b').text(formatPrice(mwstBetrag), 450, totalsY, { width: 100, align: 'right', lineBreak: false });

  totalsY += 20;
  generateHr(doc, totalsY - 4);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#ea580c');
  doc.text('Rechnungsbetrag:', 320, totalsY, { width: 120, align: 'right', lineBreak: false });
  doc.text(formatPrice(order.total), 450, totalsY, { width: 100, align: 'right', lineBreak: false });
  doc.font('Helvetica');
}

function generateFooter(doc: typeof PDFDocument, companyEmail: string) {
  doc
    .fontSize(9)
    .font('Helvetica-Bold')
    .fillColor('#1e293b')
    .text(
      'Vielen Dank für Ihren Einkauf und Ihr Vertrauen!',
      50,
      695,
      { align: 'center', width: 500 }
    )
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#64748b')
    .text(
      `Für Fragen, Kundenservice oder Anliegen erreichen Sie uns per E-Mail unter ${companyEmail}.`,
      50,
      710,
      { align: 'center', width: 500 }
    )
    .text(
      'Dieses Dokument wurde maschinell erstellt und ist ohne Unterschrift gültig.',
      50,
      722,
      { align: 'center', width: 500 }
    );
}

function generateTableRow(
  doc: typeof PDFDocument,
  y: number,
  item: string,
  quantity: string,
  unitCost: string,
  lineTotal: string
) {
  doc
    .text(item, 50, y, { width: 280 })
    .text(quantity, 335, y, { width: 45, align: 'right' })
    .text(unitCost, 385, y, { width: 75, align: 'right' })
    .text(lineTotal, 465, y, { width: 85, align: 'right' });
}

function generateHr(doc: typeof PDFDocument, y: number) {
  doc
    .strokeColor('#e2e8f0')
    .lineWidth(1)
    .moveTo(50, y)
    .lineTo(550, y)
    .stroke();
}
