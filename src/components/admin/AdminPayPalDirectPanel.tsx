'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmPayPalDirectPayment } from '@/actions/admin';

interface AdminPayPalDirectPanelProps {
  orderId: string;
  orderNumber: string;
  status: string;
  paypalDirectState?: string;
  paymentProofUrl?: string | null;
  paymentProofFileName?: string | null;
  paymentProofNote?: string | null;
  paymentProofSubmittedAt?: string | null;
  adminConfirmedAt?: string | null;
}

export default function AdminPayPalDirectPanel({
  orderId,
  orderNumber,
  status,
  paypalDirectState,
  paymentProofUrl,
  paymentProofFileName,
  paymentProofNote,
  paymentProofSubmittedAt,
  adminConfirmedAt,
}: AdminPayPalDirectPanelProps) {
  const router = useRouter();
  const [isConfirming, setIsConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isPaid = status === 'PAID' || paypalDirectState === 'ADMIN_CONFIRMED';
  const hasProof = Boolean(paymentProofUrl);
  const isPdfProof = Boolean(paymentProofUrl && paymentProofUrl.toLowerCase().endsWith('.pdf'));

  const handleConfirm = async () => {
    if (
      !confirm(
        `Haben Sie den PayPal-Zahlungseingang für Bestellung #${orderNumber} in Ihrem PayPal-Konto erhalten? Die Bestellung wird als BEZAHLT bestätigt und der Kunde erhält die offizielle Bestätigung.`
      )
    ) {
      return;
    }

    setIsConfirming(true);
    setFeedback(null);
    const res = await confirmPayPalDirectPayment(orderId);
    setIsConfirming(false);

    if (res?.error) {
      setFeedback({ type: 'error', text: res.error });
    } else {
      setFeedback({
        type: 'success',
        text: `PayPal-Zahlung für #${orderNumber} bestätigt! Der Kunde wurde benachrichtigt.`,
      });
      router.refresh();
    }
  };

  return (
    <div
      className={`rounded-xl border p-5 space-y-4 shadow-xs ${
        isPaid
          ? 'bg-emerald-50/70 border-emerald-200'
          : hasProof
            ? 'bg-blue-50/70 border-blue-200'
            : 'bg-amber-50/80 border-amber-200'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-lg">{isPaid ? '✅' : hasProof ? '📎' : '⏳'}</span>
            <h3 className="font-bold text-gray-900 text-base">
              PayPal Direktzahlung — Verifizierung (#{orderNumber})
            </h3>
          </div>
          <p className="text-xs text-gray-700 mt-1">
            {isPaid
              ? `Zahlungseingang vom Administrator bestätigt${adminConfirmedAt ? ` (${new Date(adminConfirmedAt).toLocaleString('de-DE')})` : ''}.`
              : hasProof
                ? 'Der Kunde hat einen Zahlungsnachweis hochgeladen (Bestellung vorläufig freigegeben). Bitte prüfen Sie den Zahlungseingang in Ihrem PayPal-Konto und markieren Sie die Bestellung als Bezahlt.'
                : 'Diese Bestellung wartet auf Zahlung. Sobald Sie die Zahlungsbenachrichtigung auf Ihrem PayPal-Konto erhalten, können Sie die Bestellung hier mit einem Klick bestätigen (der Bildschirm des Kunden wird automatisch aktualisiert).'}
          </p>
        </div>

        {!isPaid && (
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isConfirming}
            className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition cursor-pointer disabled:opacity-60"
          >
            {isConfirming ? 'Wird bestätigt...' : '✓ PayPal-Zahlung erhalten — Bestätigen'}
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs font-semibold border ${
            feedback.type === 'success'
              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
              : 'bg-red-100 text-red-800 border-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {hasProof && paymentProofUrl && (
        <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Hochgeladener Zahlungsnachweis (Kunde)
              </div>
              {paymentProofSubmittedAt && (
                <div className="text-[11px] text-gray-500">
                  Eingereicht am {new Date(paymentProofSubmittedAt).toLocaleString('de-DE')}
                </div>
              )}
            </div>
            <a
              href={paymentProofUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition"
            >
              {isPdfProof ? 'PDF-Nachweis öffnen →' : 'In voller Größe öffnen →'}
            </a>
          </div>

          {paymentProofNote && (
            <div className="text-xs bg-gray-50 border border-gray-200 rounded-md px-3 py-2 text-gray-700">
              <strong className="text-gray-900">Hinweis / Transaktions-ID:</strong> {paymentProofNote}
            </div>
          )}

          {!isPdfProof ? (
            <a
              href={paymentProofUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-fit rounded-lg overflow-hidden border border-gray-200 hover:opacity-95 transition"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={paymentProofUrl}
                alt={paymentProofFileName || 'PayPal Zahlungsnachweis'}
                className="max-h-64 w-auto object-contain bg-gray-50"
              />
            </a>
          ) : (
            <div className="text-xs text-gray-600 flex items-center gap-2">
              <span>📄</span>
              <span className="font-mono">{paymentProofFileName || 'zahlungsnachweis.pdf'}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
