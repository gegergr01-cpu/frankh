import PDFDocument from 'pdfkit';
import { resolveStoreLogoForPdf } from '@/lib/pdfLogo';
import {
  calculateDocumentTotals,
  type DeliveryDestination,
  type DeliveryPaymentStatus,
  type DocumentLang,
  type ManualDocumentPayload,
} from '@/lib/documentTypes';

export * from '@/lib/documentTypes';

const LABELS: Record<
  DocumentLang,
  {
    invoiceTitle: string;
    quoteTitle: string;
    invoiceNo: string;
    quoteNo: string;
    issueDate: string;
    dueDate: string;
    validUntil: string;
    deliveryDate: string;
    paymentMethod: string;
    status: string;
    customerRef: string;
    recipientInvoice: string;
    recipientQuote: string;
    taxId: string;
    colPos: string;
    colDesc: string;
    colQty: string;
    colUnit: string;
    colUnitPrice: string;
    colTotal: string;
    subtotal: string;
    discount: string;
    shipping: string;
    free: string;
    netAmount: string;
    vatIncluded: string;
    vatAdded: string;
    grandTotalInvoice: string;
    grandTotalQuote: string;
    deliverySectionTitle: string;
    shippingMethodLabel: string;
    deliveryTimeLabel: string;
    deliveryAddressLabel: string;
    multiDeliveryLabel: string;
    multiDeliverySeeSlip: string;
    deliverySlipTitle: string;
    deliverySlipSubInvoice: string;
    deliverySlipSubQuote: string;
    deliveryAddressItemPrefix: string;
    deliveryNoteLabel: string;
    addressTotalQty: string;
    noItemsAllocated: string;
    deliverySummaryTitle: string;
    deliverySummaryAddresses: string;
    deliverySummaryUnits: string;
    paymentStatuses: Record<DeliveryPaymentStatus, string>;
    bankTitle: string;
    accountHolder: string;
    bank: string;
    reference: string;
    notesTitle: string;
    footerInvoice: string;
    footerQuote: string;
    footerAuto: string;
    pageOf: string;
  }
> = {
  de: {
    invoiceTitle: 'RECHNUNG',
    quoteTitle: 'ANGEBOT',
    invoiceNo: 'Rechnungs-Nr.:',
    quoteNo: 'Angebots-Nr.:',
    issueDate: 'Datum:',
    dueDate: 'Zahlungsziel:',
    validUntil: 'Gültig bis:',
    deliveryDate: 'Lieferdatum:',
    paymentMethod: 'Zahlungsart:',
    status: 'Status:',
    customerRef: 'Ihre Referenz:',
    recipientInvoice: 'Rechnungsempfänger',
    recipientQuote: 'Angebotsempfänger',
    taxId: 'USt-IdNr. / Steuer-Nr.:',
    colPos: 'Pos.',
    colDesc: 'Artikel / Leistung',
    colQty: 'Menge',
    colUnit: 'Einheit',
    colUnitPrice: 'Einzelpreis',
    colTotal: 'Gesamt',
    subtotal: 'Zwischensumme:',
    discount: 'Rabatt:',
    shipping: 'Versandkosten:',
    free: 'Kostenlos',
    netAmount: 'Nettobetrag:',
    vatIncluded: 'Enthaltene MwSt.',
    vatAdded: 'Zzgl. MwSt.',
    grandTotalInvoice: 'Rechnungsbetrag:',
    grandTotalQuote: 'Gesamtbetrag (Angebot):',
    deliverySectionTitle: 'Lieferinformationen',
    shippingMethodLabel: 'Lieferart:',
    deliveryTimeLabel: 'Lieferzeit:',
    deliveryAddressLabel: 'Lieferadresse:',
    multiDeliveryLabel: 'Lieferadressen:',
    multiDeliverySeeSlip: 'siehe Lieferschein (Folgeseite)',
    deliverySlipTitle: 'LIEFERSCHEIN',
    deliverySlipSubInvoice: 'Lieferaufteilung zu Rechnung Nr.',
    deliverySlipSubQuote: 'Lieferaufteilung zu Angebot Nr.',
    deliveryAddressItemPrefix: 'Lieferadresse',
    deliveryNoteLabel: 'Lieferhinweis:',
    addressTotalQty: 'Gesamtmenge für diese Adresse:',
    noItemsAllocated: 'Keine Artikel für diese Adresse zugeordnet.',
    deliverySummaryTitle: 'Gesamtübersicht Lieferaufteilung',
    deliverySummaryAddresses: 'Lieferadressen',
    deliverySummaryUnits: 'Artikel gesamt',
    paymentStatuses: {
      PENDING_PAYMENT: 'Zahlung ausstehend',
      PAID: 'Bezahlt',
      PARTIAL: 'Teilbezahlt',
      COD: 'Zahlung bei Lieferung',
    },
    bankTitle: 'Bankverbindung',
    accountHolder: 'Kontoinhaber:',
    bank: 'Bank:',
    reference: 'Verwendungszweck:',
    notesTitle: 'Hinweise & Bedingungen',
    footerInvoice: 'Vielen Dank für Ihren Auftrag und Ihr Vertrauen!',
    footerQuote: 'Wir freuen uns auf Ihre Rückmeldung und stehen für Rückfragen jederzeit gerne zur Verfügung.',
    footerAuto: 'Dieses Dokument wurde maschinell erstellt und ist ohne Unterschrift gültig.',
    pageOf: 'Seite',
  },
  fr: {
    invoiceTitle: 'FACTURE',
    quoteTitle: 'DEVIS',
    invoiceNo: 'Facture N° :',
    quoteNo: 'Devis N° :',
    issueDate: 'Date d\'émission :',
    dueDate: 'Échéance :',
    validUntil: 'Valable jusqu\'au :',
    deliveryDate: 'Date de livraison :',
    paymentMethod: 'Mode de paiement :',
    status: 'Statut :',
    customerRef: 'Référence client :',
    recipientInvoice: 'Facturé à',
    recipientQuote: 'Destinataire du devis',
    taxId: 'N° TVA / SIRET :',
    colPos: 'N°',
    colDesc: 'Désignation / Prestation',
    colQty: 'Qté',
    colUnit: 'Unité',
    colUnitPrice: 'Prix unit.',
    colTotal: 'Total',
    subtotal: 'Sous-total :',
    discount: 'Remise :',
    shipping: 'Frais de livraison :',
    free: 'Gratuit',
    netAmount: 'Montant HT :',
    vatIncluded: 'Dont TVA',
    vatAdded: 'TVA',
    grandTotalInvoice: 'Total TTC à payer :',
    grandTotalQuote: 'Total TTC du devis :',
    deliverySectionTitle: 'Informations de livraison',
    shippingMethodLabel: 'Type de livraison :',
    deliveryTimeLabel: 'Délai de livraison :',
    deliveryAddressLabel: 'Adresse de livraison :',
    multiDeliveryLabel: 'Adresses de livraison :',
    multiDeliverySeeSlip: 'voir Bordereau de livraison (page suivante)',
    deliverySlipTitle: 'BORDEREAU DE LIVRAISON',
    deliverySlipSubInvoice: 'Répartition des livraisons — Facture N°',
    deliverySlipSubQuote: 'Répartition des livraisons — Devis N°',
    deliveryAddressItemPrefix: 'Adresse de livraison',
    deliveryNoteLabel: 'Instruction :',
    addressTotalQty: 'Quantité totale pour cette adresse :',
    noItemsAllocated: 'Aucun article attribué à cette adresse.',
    deliverySummaryTitle: 'Récapitulatif des livraisons',
    deliverySummaryAddresses: 'adresses de livraison',
    deliverySummaryUnits: 'articles au total',
    paymentStatuses: {
      PENDING_PAYMENT: 'En attente de paiement',
      PAID: 'Payé',
      PARTIAL: 'Partiellement payé',
      COD: 'Paiement à la livraison',
    },
    bankTitle: 'Coordonnées bancaires',
    accountHolder: 'Titulaire :',
    bank: 'Banque :',
    reference: 'Référence virement :',
    notesTitle: 'Notes & Conditions',
    footerInvoice: 'Merci pour votre commande et votre confiance !',
    footerQuote: 'Nous restons à votre entière disposition pour toute question concernant ce devis.',
    footerAuto: 'Ce document a été généré électroniquement et est valable sans signature.',
    pageOf: 'Page',
  },
  en: {
    invoiceTitle: 'INVOICE',
    quoteTitle: 'QUOTATION',
    invoiceNo: 'Invoice No.:',
    quoteNo: 'Quote No.:',
    issueDate: 'Issue Date:',
    dueDate: 'Due Date:',
    validUntil: 'Valid Until:',
    deliveryDate: 'Delivery Date:',
    paymentMethod: 'Payment Method:',
    status: 'Status:',
    customerRef: 'Reference:',
    recipientInvoice: 'Bill To',
    recipientQuote: 'Prepared For',
    taxId: 'VAT / Tax ID:',
    colPos: '#',
    colDesc: 'Item / Description',
    colQty: 'Qty',
    colUnit: 'Unit',
    colUnitPrice: 'Unit Price',
    colTotal: 'Total',
    subtotal: 'Subtotal:',
    discount: 'Discount:',
    shipping: 'Shipping:',
    free: 'Free',
    netAmount: 'Net Amount:',
    vatIncluded: 'Incl. VAT',
    vatAdded: 'Plus VAT',
    grandTotalInvoice: 'Total Due:',
    grandTotalQuote: 'Quote Total:',
    deliverySectionTitle: 'Delivery Information',
    shippingMethodLabel: 'Delivery Method:',
    deliveryTimeLabel: 'Delivery Time:',
    deliveryAddressLabel: 'Delivery Address:',
    multiDeliveryLabel: 'Delivery Addresses:',
    multiDeliverySeeSlip: 'see Delivery Slip (next page)',
    deliverySlipTitle: 'DELIVERY SLIP',
    deliverySlipSubInvoice: 'Delivery Allocation — Invoice No.',
    deliverySlipSubQuote: 'Delivery Allocation — Quote No.',
    deliveryAddressItemPrefix: 'Delivery Address',
    deliveryNoteLabel: 'Delivery Note:',
    addressTotalQty: 'Total quantity for this address:',
    noItemsAllocated: 'No items allocated to this address.',
    deliverySummaryTitle: 'Delivery Allocation Summary',
    deliverySummaryAddresses: 'delivery addresses',
    deliverySummaryUnits: 'total items',
    paymentStatuses: {
      PENDING_PAYMENT: 'Payment Pending',
      PAID: 'Paid',
      PARTIAL: 'Partially Paid',
      COD: 'Cash on Delivery',
    },
    bankTitle: 'Bank Details',
    accountHolder: 'Account Holder:',
    bank: 'Bank:',
    reference: 'Payment Reference:',
    notesTitle: 'Notes & Terms',
    footerInvoice: 'Thank you for your business and trust!',
    footerQuote: 'Please contact us if you have any questions regarding this quotation.',
    footerAuto: 'This document was electronically generated and is valid without signature.',
    pageOf: 'Page',
  },
};

function formatMoney(amount: number, lang: DocumentLang): string {
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'en' ? 'en-GB' : 'de-DE';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount);
}

function formatDateStr(dateStr: string | undefined, lang: DocumentLang): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const locale = lang === 'fr' ? 'fr-FR' : lang === 'en' ? 'en-GB' : 'de-DE';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(d);
}

function getDeliveryStatusStyle(status: DeliveryPaymentStatus | undefined) {
  switch (status) {
    case 'PAID':
      return { bg: '#dcfce7', border: '#22c55e', text: '#15803d' };
    case 'PARTIAL':
      return { bg: '#dbeafe', border: '#3b82f6', text: '#1d4ed8' };
    case 'COD':
      return { bg: '#f3e8ff', border: '#a855f7', text: '#7e22ce' };
    case 'PENDING_PAYMENT':
    default:
      return { bg: '#fef3c7', border: '#f59e0b', text: '#b45309' };
  }
}

function hasDestinationContent(dest: DeliveryDestination): boolean {
  return Boolean(
    dest.label?.trim() ||
    dest.company?.trim() ||
    dest.recipientName?.trim() ||
    dest.address?.trim() ||
    dest.postalCity?.trim() ||
    dest.phone?.trim() ||
    (dest.allocations && dest.allocations.some((a) => Number(a.quantity) > 0))
  );
}

function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/\.?0+$/, '');
}

async function resolveLogoBuffer(): Promise<Buffer | null> {
  return resolveStoreLogoForPdf();
}

export async function generateManualDocumentPDF(payload: ManualDocumentPayload): Promise<Buffer> {
  const logoBuffer = await resolveLogoBuffer();
  const lang: DocumentLang = payload.language || 'de';
  const L = LABELS[lang] || LABELS.de;
  const isQuote = payload.type === 'QUOTE';
  const accentColor = isQuote ? '#2563eb' : '#ea580c'; // Blue accent for Quotes, Brand Orange/Red for Invoices
  const totals = calculateDocumentTotals(payload);

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50, size: 'A4', bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const drawHr = (y: number, color = '#e2e8f0', width = 1) => {
        doc.save().strokeColor(color).lineWidth(width).moveTo(50, y).lineTo(545, y).stroke().restore();
      };

      // --- 1. TOP ACCENT BAR ---
      doc.rect(0, 0, 595.28, 6).fill(accentColor);

      // --- 2. HEADER (Logo left, Document Title & Issuer right) ---
      const headerTop = 36;
      if (logoBuffer) {
        try {
          doc.image(logoBuffer, 50, headerTop, { fit: [150, 48] });
        } catch {
          doc.fillColor(accentColor).font('Helvetica-Bold').fontSize(18).text(payload.companyName || 'FRANK HAUSGERÄTE', 50, headerTop + 8);
        }
      } else {
        doc.fillColor(accentColor).font('Helvetica-Bold').fontSize(18).text(payload.companyName || 'FRANK HAUSGERÄTE', 50, headerTop + 8);
      }

      doc
        .fillColor(accentColor)
        .font('Helvetica-Bold')
        .fontSize(22)
        .text(isQuote ? L.quoteTitle : L.invoiceTitle, 250, headerTop - 2, { width: 295, align: 'right' });

      let issuerY = headerTop + 26;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#1e293b')
        .text(payload.companyName || 'Frank Hausgeräte e. K.', 250, issuerY, { width: 295, align: 'right' });
      issuerY += 12;

      doc.font('Helvetica').fontSize(8.2).fillColor('#64748b');
      if (payload.companyAddress) {
        doc.text(payload.companyAddress, 250, issuerY, { width: 295, align: 'right' });
        issuerY += doc.heightOfString(payload.companyAddress, { width: 295 }) + 2;
      }
      const contactLine = [
        payload.companyEmail ? `E-Mail: ${payload.companyEmail}` : '',
        payload.companyPhone ? `Tel.: ${payload.companyPhone}` : '',
      ].filter(Boolean).join('  |  ');
      if (contactLine) {
        doc.text(contactLine, 250, issuerY, { width: 295, align: 'right' });
        issuerY += 11;
      }
      const webTaxLine = [
        payload.companyWebsite || '',
        payload.companyTaxId ? `${L.taxId} ${payload.companyTaxId}` : '',
      ].filter(Boolean).join('  |  ');
      if (webTaxLine) {
        doc.text(webTaxLine, 250, issuerY, { width: 295, align: 'right' });
        issuerY += 11;
      }

      const metaTop = Math.max(115, issuerY + 14);
      drawHr(metaTop - 10, '#cbd5e1', 1);

      // --- 3. RECIPIENT (LEFT) & DOCUMENT METADATA BOX (RIGHT) ---
      // Left: Customer / Recipient
      let leftY = metaTop;
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#64748b')
        .text((isQuote ? L.recipientQuote : L.recipientInvoice).toUpperCase(), 50, leftY);
      leftY += 13;

      if (payload.customerCompany) {
        doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0f172a')
          .text(payload.customerCompany, 50, leftY, { width: 245 });
        leftY += doc.heightOfString(payload.customerCompany, { width: 245 }) + 2;
      }
      if (payload.customerName) {
        doc.font(payload.customerCompany ? 'Helvetica' : 'Helvetica-Bold')
          .fontSize(payload.customerCompany ? 9.5 : 10.5)
          .fillColor('#0f172a')
          .text(payload.customerName, 50, leftY, { width: 245 });
        leftY += doc.heightOfString(payload.customerName, { width: 245 }) + 2;
      }

      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      const addrParts = [
        payload.customerAddress,
        payload.customerPostalCity,
        payload.customerCountry,
      ].filter(Boolean);
      for (const line of addrParts) {
        doc.text(line!, 50, leftY, { width: 245 });
        leftY += doc.heightOfString(line!, { width: 245 }) + 1;
      }
      if (payload.customerEmail) {
        leftY += 3;
        doc.fontSize(8.5).fillColor('#475569').text(`E-Mail: ${payload.customerEmail}`, 50, leftY, { width: 245 });
        leftY += 12;
      }
      if (payload.customerPhone) {
        doc.fontSize(8.5).fillColor('#475569').text(`Tel.: ${payload.customerPhone}`, 50, leftY, { width: 245 });
        leftY += 12;
      }
      if (payload.customerTaxId) {
        doc.fontSize(8.5).fillColor('#475569').text(`${L.taxId} ${payload.customerTaxId}`, 50, leftY, { width: 245 });
        leftY += 12;
      }

      // Right: Metadata Card
      const metaRows: Array<[string, string, boolean?]> = [
        [isQuote ? L.quoteNo : L.invoiceNo, payload.documentNumber || '-', true],
        [L.issueDate, formatDateStr(payload.issueDate, lang)],
      ];
      if (payload.dueOrValidDate) {
        metaRows.push([isQuote ? L.validUntil : L.dueDate, formatDateStr(payload.dueOrValidDate, lang)]);
      }
      if (!isQuote && payload.deliveryDate) {
        metaRows.push([L.deliveryDate, formatDateStr(payload.deliveryDate, lang)]);
      }
      if (!isQuote && payload.paymentMethod) {
        metaRows.push([L.paymentMethod, payload.paymentMethod]);
      }
      if (!isQuote && payload.paymentStatus) {
        metaRows.push([L.status, payload.paymentStatus]);
      }
      if (payload.customerReference) {
        metaRows.push([L.customerRef, payload.customerReference]);
      }

      const boxX = 315;
      const boxW = 230;
      const boxH = metaRows.length * 16 + 16;
      doc.roundedRect(boxX, metaTop - 2, boxW, boxH, 6).fill('#f8fafc');
      doc.roundedRect(boxX, metaTop - 2, boxW, boxH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();

      let rightY = metaTop + 7;
      for (const [k, v, highlight] of metaRows) {
        doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
          .text(k, boxX + 10, rightY, { width: 95 });
        doc.font(highlight ? 'Helvetica-Bold' : 'Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(highlight ? accentColor : '#0f172a')
          .text(v, boxX + 105, rightY, { width: 115, align: 'right' });
        rightY += 16;
      }

      let cursorY = Math.max(leftY, metaTop + boxH) + 18;

      // --- 4. INTRO TEXT (OPTIONAL) ---
      if (payload.introText && payload.introText.trim()) {
        doc.font('Helvetica').fontSize(9).fillColor('#334155')
          .text(payload.introText.trim(), 50, cursorY, { width: 495, lineGap: 2 });
        cursorY += doc.heightOfString(payload.introText.trim(), { width: 495, lineGap: 2 }) + 16;
      }

      // --- 5. LINE ITEMS TABLE ---
      const drawTableHeader = (y: number) => {
        doc.roundedRect(50, y, 495, 22, 4).fill('#0f172a');
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#ffffff');
        doc.text(L.colPos, 56, y + 7, { width: 24 });
        doc.text(L.colDesc, 84, y + 7, { width: 225 });
        doc.text(L.colQty, 312, y + 7, { width: 42, align: 'right' });
        doc.text(L.colUnit, 358, y + 7, { width: 40, align: 'center' });
        doc.text(L.colUnitPrice, 400, y + 7, { width: 68, align: 'right' });
        doc.text(L.colTotal, 470, y + 7, { width: 70, align: 'right' });
        return y + 28;
      };

      cursorY = drawTableHeader(cursorY);

      const items = payload.items || [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const qty = Number(item.quantity) || 0;
        const unitPrice = Number(item.unitPrice) || 0;
        const lineTotal = qty * unitPrice;

        const titleText = item.description || '-';
        const detailsText = (item.details || '').trim();

        doc.font('Helvetica-Bold').fontSize(9);
        const titleH = doc.heightOfString(titleText, { width: 225 });
        let detailsH = 0;
        if (detailsText) {
          doc.font('Helvetica').fontSize(8);
          detailsH = doc.heightOfString(detailsText, { width: 225 }) + 2;
        }
        const rowH = Math.max(22, titleH + detailsH + 10);

        // Page break if row would collide with footer
        if (cursorY + rowH > 730) {
          doc.addPage();
          doc.rect(0, 0, 595.28, 6).fill(accentColor);
          cursorY = drawTableHeader(40);
        }

        // Subtle zebra striping
        if (i % 2 === 1) {
          doc.rect(50, cursorY - 4, 495, rowH).fill('#f8fafc');
        }

        doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
          .text(String(i + 1), 56, cursorY, { width: 24 });

        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
          .text(titleText, 84, cursorY, { width: 225 });

        if (detailsText) {
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(detailsText, 84, cursorY + titleH + 2, { width: 225 });
        }

        doc.font('Helvetica').fontSize(9).fillColor('#1e293b')
          .text(String(qty), 312, cursorY, { width: 42, align: 'right' })
          .text(item.unit || 'Stk.', 358, cursorY, { width: 40, align: 'center' })
          .text(formatMoney(unitPrice, lang), 400, cursorY, { width: 68, align: 'right' });

        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
          .text(formatMoney(lineTotal, lang), 470, cursorY, { width: 70, align: 'right' });

        cursorY += rowH;
        drawHr(cursorY - 4, '#f1f5f9', 0.7);
      }

      // --- 6. DELIVERY INFO (LEFT) & TOTALS BLOCK (RIGHT) ---
      const shippingMethodText = (payload.shippingMethod || '').trim();
      const deliveryTimeText = (payload.deliveryTime || '').trim();
      const deliveryMode = payload.deliveryAddressMode || 'SAME_AS_BILLING';
      const validDestinations = (payload.deliveryDestinations || []).filter(hasDestinationContent);
      const isMultiDelivery = deliveryMode === 'MULTIPLE_ADDRESSES' && validDestinations.length > 0;
      const singleDest = deliveryMode === 'SINGLE_ADDRESS' && validDestinations.length > 0 ? validDestinations[0] : null;

      // Build single-address lines if applicable
      const singleDestLines: string[] = [];
      if (singleDest) {
        if (singleDest.label?.trim()) singleDestLines.push(singleDest.label.trim());
        if (singleDest.company?.trim()) singleDestLines.push(singleDest.company.trim());
        if (singleDest.recipientName?.trim()) singleDestLines.push(singleDest.recipientName.trim());
        if (singleDest.address?.trim()) singleDestLines.push(singleDest.address.trim());
        if (singleDest.postalCity?.trim()) singleDestLines.push(singleDest.postalCity.trim());
        if (singleDest.country?.trim()) singleDestLines.push(singleDest.country.trim());
        if (singleDest.phone?.trim()) singleDestLines.push(`Tel.: ${singleDest.phone.trim()}`);
      }
      const singleDestStatus: DeliveryPaymentStatus = singleDest?.paymentStatus || 'PENDING_PAYMENT';
      const singleDestStatusLabel = L.paymentStatuses[singleDestStatus] || L.paymentStatuses.PENDING_PAYMENT;

      const hasDeliveryInfo = Boolean(
        shippingMethodText || deliveryTimeText || singleDestLines.length > 0 || isMultiDelivery
      );

      // Measure delivery card height in advance for clean page-break calculation
      let deliveryCardH = 0;
      let shipMethodValH = 0;
      let delivTimeValH = 0;
      let singleAddrBlockH = 0;
      let multiAddrBlockH = 0;
      if (hasDeliveryInfo) {
        doc.font('Helvetica-Bold').fontSize(8.5);
        if (shippingMethodText) {
          shipMethodValH = doc.heightOfString(shippingMethodText, { width: 184 });
        }
        if (deliveryTimeText) {
          delivTimeValH = doc.heightOfString(deliveryTimeText, { width: 184 });
        }
        if (singleDestLines.length > 0) {
          doc.font('Helvetica').fontSize(8);
          const joined = singleDestLines.join('\n');
          singleAddrBlockH = 12 + doc.heightOfString(joined, { width: 184, lineGap: 1.5 }) + 20; // +20 for status pill
        }
        if (isMultiDelivery) {
          doc.font('Helvetica-Bold').fontSize(8.5);
          const mLine1 = `${validDestinations.length} ${L.deliverySummaryAddresses}`;
          doc.font('Helvetica').fontSize(7.8);
          const mLine2 = `(${L.multiDeliverySeeSlip})`;
          multiAddrBlockH =
            12 +
            doc.heightOfString(mLine1, { width: 184 }) +
            2 +
            doc.heightOfString(mLine2, { width: 184 });
        }

        const hasBelowMethod = Boolean(deliveryTimeText || singleDestLines.length > 0 || isMultiDelivery);
        const hasBelowTime = Boolean(singleDestLines.length > 0 || isMultiDelivery);
        deliveryCardH =
          28 +
          (shippingMethodText ? 11 + shipMethodValH + (hasBelowMethod ? 8 : 0) : 0) +
          (deliveryTimeText ? 11 + delivTimeValH + (hasBelowTime ? 8 : 0) : 0) +
          singleAddrBlockH +
          multiAddrBlockH +
          10;
      }

      const estimatedTotalsH = Math.max(130, deliveryCardH + 20);
      if (cursorY + estimatedTotalsH > 750) {
        doc.addPage();
        doc.rect(0, 0, 595.28, 6).fill(accentColor);
        cursorY = 45;
      }

      cursorY += 10;
      const sectionStartY = cursorY;

      // Left column: Delivery method, delivery time & delivery address summary
      let leftEndY = sectionStartY;
      if (hasDeliveryInfo) {
        const cardX = 50;
        const cardW = 208;
        doc.roundedRect(cardX, sectionStartY - 2, cardW, deliveryCardH, 6).fill('#f8fafc');
        doc.roundedRect(cardX, sectionStartY - 2, cardW, deliveryCardH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();

        let dy = sectionStartY + 8;
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
          .text(L.deliverySectionTitle, cardX + 12, dy, { width: 184 });
        dy += 16;

        const hasBelowMethod = Boolean(deliveryTimeText || singleDestLines.length > 0 || isMultiDelivery);
        const hasBelowTime = Boolean(singleDestLines.length > 0 || isMultiDelivery);

        if (shippingMethodText) {
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(L.shippingMethodLabel, cardX + 12, dy, { width: 184 });
          dy += 11;
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
            .text(shippingMethodText, cardX + 12, dy, { width: 184 });
          dy += shipMethodValH + (hasBelowMethod ? 8 : 0);
        }

        if (deliveryTimeText) {
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(L.deliveryTimeLabel, cardX + 12, dy, { width: 184 });
          dy += 11;
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
            .text(deliveryTimeText, cardX + 12, dy, { width: 184 });
          dy += delivTimeValH + (hasBelowTime ? 8 : 0);
        }

        if (singleDestLines.length > 0) {
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(L.deliveryAddressLabel, cardX + 12, dy, { width: 184 });
          dy += 11;
          const joined = singleDestLines.join('\n');
          doc.font('Helvetica').fontSize(8).fillColor('#0f172a')
            .text(joined, cardX + 12, dy, { width: 184, lineGap: 1.5 });
          dy += doc.heightOfString(joined, { width: 184, lineGap: 1.5 }) + 5;

          // Status pill for single delivery address
          const stStyle = getDeliveryStatusStyle(singleDestStatus);
          doc.font('Helvetica-Bold').fontSize(7.2);
          const pillW = Math.min(184, doc.widthOfString(singleDestStatusLabel) + 14);
          doc.roundedRect(cardX + 12, dy, pillW, 14, 3).fill(stStyle.bg);
          doc.roundedRect(cardX + 12, dy, pillW, 14, 3).strokeColor(stStyle.border).lineWidth(0.6).stroke();
          doc.fillColor(stStyle.text).text(singleDestStatusLabel, cardX + 19, dy + 3.5, {
            width: pillW - 14,
            lineBreak: false,
          });
        }

        if (isMultiDelivery) {
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(L.multiDeliveryLabel, cardX + 12, dy, { width: 184 });
          dy += 11;
          const mLine1 = `${validDestinations.length} ${L.deliverySummaryAddresses}`;
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor(accentColor)
            .text(mLine1, cardX + 12, dy, { width: 184 });
          dy += doc.heightOfString(mLine1, { width: 184 }) + 2;
          doc.font('Helvetica').fontSize(7.8).fillColor('#475569')
            .text(`(${L.multiDeliverySeeSlip})`, cardX + 12, dy, { width: 184 });
        }

        leftEndY = sectionStartY - 2 + deliveryCardH;
      }

      // Right column: Totals
      let rightCursorY = sectionStartY;
      const totLabelX = 275;
      const totValX = 440;

      const drawTotalRow = (label: string, val: string, bold = false, color = '#1e293b') => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(bold ? color : '#64748b')
          .text(label, totLabelX, rightCursorY, { width: 160, align: 'right' });
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(color)
          .text(val, totValX, rightCursorY, { width: 98, align: 'right' });
        rightCursorY += 16;
      };

      drawTotalRow(L.subtotal, formatMoney(totals.itemsSubtotal, lang));

      if (totals.discountAmount > 0) {
        const discLabel =
          payload.discountType === 'PERCENT'
            ? `${L.discount.replace(':', '')} (${payload.discountValue}%):`
            : L.discount;
        drawTotalRow(discLabel, `- ${formatMoney(totals.discountAmount, lang)}`, false, '#16a34a');
      }

      if (totals.shipping > 0) {
        drawTotalRow(L.shipping, formatMoney(totals.shipping, lang));
      }

      if (payload.taxRate > 0) {
        if (payload.taxMode === 'EXCLUSIVE') {
          drawTotalRow(L.netAmount, formatMoney(totals.netAmount, lang));
          drawTotalRow(`${L.vatAdded} (${payload.taxRate}%):`, formatMoney(totals.taxAmount, lang));
        } else {
          drawTotalRow(L.netAmount, formatMoney(totals.netAmount, lang));
          drawTotalRow(`${L.vatIncluded} (${payload.taxRate}%):`, formatMoney(totals.taxAmount, lang));
        }
      }

      rightCursorY += 4;
      doc.roundedRect(270, rightCursorY - 4, 275, 28, 5).fill(isQuote ? '#eff6ff' : '#fff7ed');
      doc.roundedRect(270, rightCursorY - 4, 275, 28, 5).strokeColor(accentColor).lineWidth(1).stroke();

      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a')
        .text(isQuote ? L.grandTotalQuote : L.grandTotalInvoice, 276, rightCursorY + 5, {
          width: 160,
          align: 'right',
          lineBreak: false,
        });
      doc.font('Helvetica-Bold').fontSize(11).fillColor(accentColor)
        .text(formatMoney(totals.grandTotal, lang), 440, rightCursorY + 4, {
          width: 98,
          align: 'right',
          lineBreak: false,
        });

      const rightEndY = rightCursorY + 24;
      cursorY = Math.max(leftEndY, rightEndY) + 16;

      // --- 7. BANK DETAILS & NOTES ---
      const hasBank = Boolean(
        payload.showBankDetails &&
        (payload.bankIban || payload.bankName || payload.bankAccountHolder)
      );
      const hasNotes = Boolean(payload.notes && payload.notes.trim());

      if (hasBank || hasNotes) {
        const estimatedExtraH = (hasBank ? 85 : 0) + (hasNotes ? 65 : 0);
        if (cursorY + estimatedExtraH > 745) {
          doc.addPage();
          doc.rect(0, 0, 595.28, 6).fill(accentColor);
          cursorY = 45;
        }
      }

      if (hasBank) {
        const bankLines: Array<[string, string]> = [];
        if (payload.bankAccountHolder) bankLines.push([L.accountHolder, payload.bankAccountHolder]);
        if (payload.bankName) bankLines.push([L.bank, payload.bankName]);
        if (payload.bankIban) bankLines.push(['IBAN:', payload.bankIban]);
        if (payload.bankBic) bankLines.push(['BIC / SWIFT:', payload.bankBic]);
        if (payload.documentNumber) bankLines.push([L.reference, payload.documentNumber]);

        const bBoxH = bankLines.length * 14 + 28;
        doc.roundedRect(50, cursorY, 495, bBoxH, 6).fill('#f8fafc');
        doc.roundedRect(50, cursorY, 495, bBoxH, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();

        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
          .text(L.bankTitle, 62, cursorY + 9);

        let by = cursorY + 24;
        for (const [bk, bv] of bankLines) {
          doc.font('Helvetica').fontSize(8.5).fillColor('#64748b').text(bk, 62, by, { width: 120 });
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a').text(bv, 185, by, { width: 345 });
          by += 14;
        }
        cursorY += bBoxH + 14;
      }

      if (hasNotes) {
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
          .text(L.notesTitle, 50, cursorY);
        cursorY += 13;
        doc.font('Helvetica').fontSize(8.5).fillColor('#475569')
          .text(payload.notes!.trim(), 50, cursorY, { width: 495, lineGap: 2 });
        cursorY += doc.heightOfString(payload.notes!.trim(), { width: 495, lineGap: 2 }) + 14;
      }

      // --- 7B. DEDICATED DELIVERY SLIP PAGE(S) (BORDEREAU DE LIVRAISON / LIEFERSCHEIN) ---
      const shouldRenderDeliverySlip =
        (deliveryMode === 'MULTIPLE_ADDRESSES' && validDestinations.length > 0) ||
        (deliveryMode === 'SINGLE_ADDRESS' && Boolean(payload.includeDeliverySlip) && validDestinations.length > 0);

      if (shouldRenderDeliverySlip) {
        const drawDeliverySlipHeader = (isContinuation = false) => {
          doc.addPage();
          doc.rect(0, 0, 595.28, 6).fill(accentColor);

          const topY = 30;
          if (logoBuffer) {
            try {
              doc.image(logoBuffer, 50, topY, { fit: [130, 38] });
            } catch {
              doc.fillColor(accentColor).font('Helvetica-Bold').fontSize(15)
                .text(payload.companyName || 'FRANK HAUSGERÄTE', 50, topY + 6);
            }
          } else {
            doc.fillColor(accentColor).font('Helvetica-Bold').fontSize(15)
              .text(payload.companyName || 'FRANK HAUSGERÄTE', 50, topY + 6);
          }

          doc.fillColor(accentColor).font('Helvetica-Bold').fontSize(18)
            .text(L.deliverySlipTitle, 210, topY, { width: 335, align: 'right' });

          const subPrefix = isQuote ? L.deliverySlipSubQuote : L.deliverySlipSubInvoice;
          doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155')
            .text(`${subPrefix} ${payload.documentNumber || '-'}`, 210, topY + 23, {
              width: 335,
              align: 'right',
            });

          const metaParts = [
            `${L.issueDate} ${formatDateStr(payload.issueDate, lang)}`,
            shippingMethodText ? `${L.shippingMethodLabel} ${shippingMethodText}` : '',
            deliveryTimeText ? `${L.deliveryTimeLabel} ${deliveryTimeText}` : '',
          ].filter(Boolean);
          doc.font('Helvetica').fontSize(8).fillColor('#64748b')
            .text(metaParts.join('  •  '), 210, topY + 35, { width: 335, align: 'right' });

          const hrY = topY + 54;
          drawHr(hrY, '#cbd5e1', 1);

          if (!isContinuation) {
            const customerDisplay = [payload.customerCompany, payload.customerName].filter(Boolean).join(' — ');
            if (customerDisplay) {
              doc.font('Helvetica').fontSize(8).fillColor('#64748b')
                .text(`${isQuote ? L.recipientQuote : L.recipientInvoice}: `, 50, hrY + 8, { continued: true })
                .font('Helvetica-Bold').fillColor('#0f172a').text(customerDisplay);
              return hrY + 26;
            }
          }
          return hrY + 14;
        };

        let slipY = drawDeliverySlipHeader(false);
        let grandAllocatedUnits = 0;
        const statusCounts: Partial<Record<DeliveryPaymentStatus, number>> = {};

        for (let dIdx = 0; dIdx < validDestinations.length; dIdx++) {
          const dest = validDestinations[dIdx];
          const destStatus: DeliveryPaymentStatus = dest.paymentStatus || 'PENDING_PAYMENT';
          statusCounts[destStatus] = (statusCounts[destStatus] || 0) + 1;
          const statusLabel = L.paymentStatuses[destStatus] || L.paymentStatuses.PENDING_PAYMENT;
          const stStyle = getDeliveryStatusStyle(destStatus);

          // Resolve allocated items for this destination
          const rawAllocations = (dest.allocations || []).filter((a) => Number(a.quantity) > 0);
          const resolvedItems: Array<{ description: string; unit: string; quantity: number }> =
            rawAllocations.length > 0
              ? rawAllocations.map((a) => {
                  const matched = items[a.itemIndex];
                  return {
                    description: (matched?.description || a.description || '-').trim(),
                    unit: matched?.unit || a.unit || 'Stk.',
                    quantity: Number(a.quantity) || 0,
                  };
                })
              : deliveryMode === 'SINGLE_ADDRESS'
                ? items.map((it) => ({
                    description: (it.description || '-').trim(),
                    unit: it.unit || 'Stk.',
                    quantity: Number(it.quantity) || 0,
                  }))
                : [];

          const destTotalQty = resolvedItems.reduce((s, r) => s + r.quantity, 0);
          grandAllocatedUnits += destTotalQty;

          // Build address display lines
          const destAddressLines: string[] = [];
          if (dest.company?.trim()) destAddressLines.push(dest.company.trim());
          if (dest.recipientName?.trim()) destAddressLines.push(dest.recipientName.trim());
          const streetCity = [dest.address?.trim(), dest.postalCity?.trim(), dest.country?.trim()]
            .filter(Boolean)
            .join(', ');
          if (streetCity) destAddressLines.push(streetCity);
          if (dest.phone?.trim()) destAddressLines.push(`Tel.: ${dest.phone.trim()}`);
          const destNoteText = (dest.notes || '').trim();

          // Measure card height before drawing
          const headerH = 26;
          doc.font('Helvetica').fontSize(8.5);
          const addrJoined = destAddressLines.join('\n');
          const addrH = addrJoined ? doc.heightOfString(addrJoined, { width: 470, lineGap: 1.5 }) + 8 : 6;
          const noteH = destNoteText
            ? doc.heightOfString(`${L.deliveryNoteLabel} ${destNoteText}`, { width: 470 }) + 6
            : 0;

          const itemRowHeights: number[] = [];
          doc.font('Helvetica').fontSize(8.5);
          for (const ri of resolvedItems) {
            const h = Math.max(17, doc.heightOfString(ri.description, { width: 325 }) + 7);
            itemRowHeights.push(h);
          }
          const tableH =
            resolvedItems.length > 0
              ? 18 + itemRowHeights.reduce((a, b) => a + b, 0) + 20
              : 24;

          const cardH = headerH + 8 + addrH + noteH + tableH + 6;

          // Page break if card doesn't fit above footer
          if (slipY + cardH > 748) {
            slipY = drawDeliverySlipHeader(true);
          }

          // Card Container
          const cX = 50;
          const cW = 495;
          doc.roundedRect(cX, slipY, cW, cardH, 6).fill('#ffffff');
          doc.roundedRect(cX, slipY, cW, cardH, 6).strokeColor('#cbd5e1').lineWidth(0.9).stroke();

          // Card Top Header Strip
          doc.save();
          doc.roundedRect(cX, slipY, cW, headerH, 6).clip();
          doc.rect(cX, slipY, cW, headerH).fill('#f1f5f9');
          doc.restore();
          doc.save().strokeColor('#e2e8f0').lineWidth(0.7).moveTo(cX, slipY + headerH).lineTo(cX + cW, slipY + headerH).stroke().restore();

          // Status Pill (Right-aligned inside card header)
          doc.font('Helvetica-Bold').fontSize(7.8);
          const statusPillW = Math.min(185, doc.widthOfString(statusLabel) + 18);
          const statusPillX = cX + cW - statusPillW - 10;
          doc.roundedRect(statusPillX, slipY + 5, statusPillW, 16, 4).fill(stStyle.bg);
          doc.roundedRect(statusPillX, slipY + 5, statusPillW, 16, 4).strokeColor(stStyle.border).lineWidth(0.7).stroke();
          doc.fillColor(stStyle.text).text(statusLabel, statusPillX + 9, slipY + 9, {
            width: statusPillW - 18,
            align: 'center',
            lineBreak: false,
          });

          // Destination Heading (Left inside card header)
          const destTitle = dest.label?.trim()
            ? `${L.deliveryAddressItemPrefix} #${dIdx + 1} — ${dest.label.trim()}`
            : `${L.deliveryAddressItemPrefix} #${dIdx + 1}${dest.company?.trim() ? ` — ${dest.company.trim()}` : dest.recipientName?.trim() ? ` — ${dest.recipientName.trim()}` : ''}`;
          doc.font('Helvetica-Bold').fontSize(9.2).fillColor('#0f172a')
            .text(destTitle, cX + 12, slipY + 8, {
              width: statusPillX - (cX + 20),
              ellipsis: true,
              lineBreak: false,
            });

          let cy = slipY + headerH + 8;

          // Address details
          if (addrJoined) {
            doc.font('Helvetica').fontSize(8.5).fillColor('#1e293b')
              .text(addrJoined, cX + 12, cy, { width: 470, lineGap: 1.5 });
            cy += addrH;
          }

          // Optional delivery note
          if (destNoteText) {
            doc.font('Helvetica-Bold').fontSize(8).fillColor('#475569')
              .text(`${L.deliveryNoteLabel} `, cX + 12, cy, { continued: true, width: 470 })
              .font('Helvetica').fillColor('#475569').text(destNoteText);
            cy += noteH;
          }

          // Items & Quantities Mini-Table
          if (resolvedItems.length > 0) {
            const tX = cX + 12;
            const tW = cW - 24;
            doc.roundedRect(tX, cy, tW, 18, 3).fill('#0f172a');
            doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#ffffff');
            doc.text(L.colPos, tX + 6, cy + 5, { width: 24 });
            doc.text(L.colDesc, tX + 34, cy + 5, { width: 325 });
            doc.text(L.colQty, tX + 365, cy + 5, { width: 46, align: 'right' });
            doc.text(L.colUnit, tX + 416, cy + 5, { width: 48, align: 'center' });
            cy += 18;

            for (let rIdx = 0; rIdx < resolvedItems.length; rIdx++) {
              const ri = resolvedItems[rIdx];
              const rh = itemRowHeights[rIdx];
              if (rIdx % 2 === 1) {
                doc.rect(tX, cy, tW, rh).fill('#f8fafc');
              }
              doc.font('Helvetica').fontSize(8.2).fillColor('#64748b')
                .text(String(rIdx + 1), tX + 6, cy + 4, { width: 24 });
              doc.font('Helvetica-Bold').fontSize(8.3).fillColor('#0f172a')
                .text(ri.description, tX + 34, cy + 4, { width: 325 });
              doc.font('Helvetica-Bold').fontSize(8.8).fillColor(accentColor)
                .text(formatQty(ri.quantity), tX + 365, cy + 4, { width: 46, align: 'right' });
              doc.font('Helvetica').fontSize(8.2).fillColor('#334155')
                .text(ri.unit, tX + 416, cy + 4, { width: 48, align: 'center' });

              cy += rh;
              doc.save().strokeColor('#f1f5f9').lineWidth(0.6).moveTo(tX, cy).lineTo(tX + tW, cy).stroke().restore();
            }

            // Card footer subtotal
            doc.font('Helvetica').fontSize(8).fillColor('#64748b')
              .text(L.addressTotalQty, tX + 180, cy + 5, { width: 180, align: 'right' });
            doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
              .text(formatQty(destTotalQty), tX + 365, cy + 4.5, { width: 46, align: 'right' });
          } else {
            doc.font('Helvetica').fontSize(8).fillColor('#94a3b8')
              .text(L.noItemsAllocated, cX + 12, cy + 2, { width: 470 });
          }

          slipY += cardH + 12;
        }

        // Delivery Slip Summary Box
        const summaryH = 38;
        if (slipY + summaryH > 748) {
          slipY = drawDeliverySlipHeader(true);
        }

        doc.roundedRect(50, slipY, 495, summaryH, 6).fill('#f8fafc');
        doc.roundedRect(50, slipY, 495, summaryH, 6).strokeColor(accentColor).lineWidth(0.9).stroke();

        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a')
          .text(L.deliverySummaryTitle, 62, slipY + 7, { width: 470 });

        const statusBreakdown = (Object.entries(statusCounts) as Array<[DeliveryPaymentStatus, number]>)
          .filter(([, count]) => count > 0)
          .map(([st, count]) => `${count}× ${L.paymentStatuses[st]}`)
          .join('  |  ');

        const summaryLine = [
          `${validDestinations.length} ${L.deliverySummaryAddresses}`,
          `${formatQty(grandAllocatedUnits)} ${L.deliverySummaryUnits}`,
          statusBreakdown,
        ]
          .filter(Boolean)
          .join('   •   ');

        doc.font('Helvetica').fontSize(8.2).fillColor('#334155')
          .text(summaryLine, 62, slipY + 21, { width: 470 });
      }

      // --- 8. FOOTER ON ALL PAGES ---
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        drawHr(765, '#e2e8f0', 0.8);
        doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#334155')
          .text(isQuote ? L.footerQuote : L.footerInvoice, 50, 773, { width: 495, align: 'center' });
        doc.font('Helvetica').fontSize(7.5).fillColor('#64748b')
          .text(
            `${payload.companyName} • ${payload.companyAddress}${payload.companyEmail ? ` • ${payload.companyEmail}` : ''}`,
            50,
            786,
            { width: 495, align: 'center' }
          )
          .text(
            `${L.footerAuto}${range.count > 1 ? `   |   ${L.pageOf} ${i + 1} / ${range.count}` : ''}`,
            50,
            797,
            { width: 495, align: 'center' }
          );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
