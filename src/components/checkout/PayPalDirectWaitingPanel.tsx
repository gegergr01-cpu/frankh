'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  checkPayPalDirectOrderStatus,
  submitPayPalPaymentProof,
} from '@/actions/checkout';

export interface PayPalDirectWaitingData {
  orderId: string;
  orderNumber: string;
  proofToken: string;
  url: string;
  total: number;
  formattedTotal: string;
  modalTitle: string;
  modalInfo: string;
  buttonLabel: string;
  successUrl: string;
}

interface PayPalDirectWaitingPanelProps {
  data: PayPalDirectWaitingData;
  onConfirmed: () => void;
  onCancel?: () => void;
}

export default function PayPalDirectWaitingPanel({
  data,
  onConfirmed,
  onCancel,
}: PayPalDirectWaitingPanelProps) {
  const [copiedField, setCopiedField] = useState<'order' | 'amount' | null>(null);
  const [paypalLinkOpened, setPaypalLinkOpened] = useState(false);

  // Proof upload state (Option 1)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [referenceNote, setReferenceNote] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Confirmed state (triggered by Option 1 proof upload OR Option 2 admin confirmation)
  const [confirmedState, setConfirmedState] = useState<'PROOF' | 'ADMIN' | null>(null);
  const confirmedRef = useRef(false);

  // Clean up object URL preview
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Option 2 Live Polling: check every 5s (and immediately on tab return) if Admin confirmed receipt on PayPal
  useEffect(() => {
    if (confirmedRef.current) return;

    const checkNow = async () => {
      if (confirmedRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await checkPayPalDirectOrderStatus(data.orderId, data.proofToken);
        if (res?.confirmed && !confirmedRef.current) {
          confirmedRef.current = true;
          setConfirmedState(res.paypalDirectState === 'PROOF_SUBMITTED' ? 'PROOF' : 'ADMIN');
          setTimeout(() => {
            onConfirmed();
          }, 900);
        }
      } catch {
        // silent retry on next tick
      }
    };

    const interval = setInterval(checkNow, 5000);
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        checkNow();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [data.orderId, data.proofToken, onConfirmed]);

  const copyText = (text: string, field: 'order' | 'amount') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0] || null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Die Datei ist zu groß (maximal 10 MB erlaubt).');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (file.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);

    if (!selectedFile) {
      setUploadError('Bitte wählen Sie zuerst einen Screenshot oder ein PDF als Zahlungsnachweis aus.');
      return;
    }

    setIsUploading(true);
    try {
      const fd = new FormData();
      fd.set('orderId', data.orderId);
      fd.set('proofToken', data.proofToken);
      fd.set('file', selectedFile);
      if (referenceNote.trim()) {
        fd.set('referenceNote', referenceNote.trim());
      }

      const res: any = await submitPayPalPaymentProof(fd);
      if (res?.error) {
        setUploadError(res.error);
        setIsUploading(false);
        return;
      }

      confirmedRef.current = true;
      setConfirmedState('PROOF');
      setTimeout(() => {
        onConfirmed();
      }, 900);
    } catch {
      setUploadError('Beim Hochladen ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut.');
      setIsUploading(false);
    }
  };

  return (
    <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden mx-auto">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#003087] to-[#0070ba] px-6 py-5 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            {confirmedState ? (
              <svg className="w-6 h-6 text-emerald-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <div className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
            )}
          </div>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">{data.modalTitle}</h2>
            <p className="text-xs text-blue-100">
              {confirmedState
                ? `Bestellung #${data.orderNumber} bestätigt!`
                : `Bestellung #${data.orderNumber} — Zahlungsbestätigung ausstehend`}
            </p>
          </div>
        </div>
      </div>

      {confirmedState ? (
        <div className="p-8 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <svg className="w-9 h-9" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-xl font-extrabold text-slate-900">
            {confirmedState === 'ADMIN'
              ? 'PayPal-Zahlung bestätigt!'
              : 'Zahlungsnachweis erhalten!'}
          </h3>
          <p className="text-sm text-slate-600">
            Ihre Bestellung <strong>#{data.orderNumber}</strong> wurde erfolgreich validiert. Sie werden nun zur Bestellbestätigung weitergeleitet...
          </p>
        </div>
      ) : (
        <div className="p-6 space-y-5">
          {/* Live Waiting / Loading Banner (Option 2 auto-confirmation) */}
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-3">
            <div className="mt-0.5 w-4 h-4 border-2 border-amber-400 border-t-amber-700 rounded-full animate-spin shrink-0" />
            <div className="text-xs text-amber-950 leading-relaxed">
              <p className="font-bold">Warte auf Zahlungsbestätigung (Bestellung noch nicht abgeschlossen)</p>
              <p className="text-amber-800 mt-0.5">
                Bitte führen Sie zuerst die PayPal-Zahlung durch. Laden Sie danach unten Ihren <strong>Zahlungsnachweis</strong> hoch — oder warten Sie kurz, bis unser Team den Zahlungseingang auf PayPal bestätigt (diese Seite aktualisiert sich automatisch).
              </p>
            </div>
          </div>

          {/* Step 1: Order Reference, Amount & PayPal Link */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#003087]">
              Schritt 1 — Per PayPal bezahlen
            </div>

            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-slate-200">
              <div>
                <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">
                  Bestellnummer (Verwendungszweck)
                </div>
                <div className="text-base font-black font-mono text-slate-900">#{data.orderNumber}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(`#${data.orderNumber}`, 'order')}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
              >
                {copiedField === 'order' ? '✓ Kopiert' : 'Kopieren'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">
                  Zu zahlender Betrag
                </div>
                <div className="text-xl font-black text-[#003087]">{data.formattedTotal}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(data.total.toFixed(2).replace('.', ','), 'amount')}
                className="px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
              >
                {copiedField === 'amount' ? '✓ Kopiert' : 'Betrag kopieren'}
              </button>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line pt-1">
              {data.modalInfo}
            </p>

            <a
              href={data.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setPaypalLinkOpened(true)}
              className="w-full inline-flex items-center justify-center gap-2 bg-[#0070ba] hover:bg-[#003087] text-white font-extrabold text-sm sm:text-base py-3.5 px-6 rounded-xl shadow-md transition-colors"
            >
              <span>{data.buttonLabel}</span>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>

            {paypalLinkOpened && (
              <p className="text-[11px] text-blue-800 text-center font-medium">
                PayPal wurde in einem neuen Tab geöffnet. Kehren Sie nach der Zahlung hierher zurück, um Ihren Nachweis hochzuladen.
              </p>
            )}
          </div>

          {/* Step 2: Upload Payment Proof (Option 1) */}
          <form onSubmit={handleSubmitProof} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                Schritt 2 — Zahlungsnachweis hochladen (Sofortige Bestätigung)
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Laden Sie einen Screenshot oder die PDF-Quittung Ihrer PayPal-Zahlung hoch, um Ihre Bestellung sofort zu bestätigen.
              </p>
            </div>

            <label className="block border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-xl p-4 text-center cursor-pointer transition bg-slate-50/60">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              {selectedFile ? (
                <div className="space-y-2">
                  {previewUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewUrl}
                      alt="Vorschau Zahlungsnachweis"
                      className="max-h-32 mx-auto rounded-lg border border-slate-200 object-contain"
                    />
                  )}
                  <div className="text-xs font-bold text-slate-800 truncate">
                    📎 {selectedFile.name}
                  </div>
                  <div className="text-[11px] text-blue-600 underline">Andere Datei auswählen</div>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="text-2xl">📤</div>
                  <div className="text-xs font-bold text-slate-800">
                    Screenshot oder PDF-Beleg auswählen
                  </div>
                  <div className="text-[11px] text-slate-500">JPG, PNG, WebP oder PDF (max. 10 MB)</div>
                </div>
              )}
            </label>

            <div>
              <input
                type="text"
                value={referenceNote}
                onChange={(e) => setReferenceNote(e.target.value)}
                placeholder="PayPal-Transaktions-ID oder Hinweis (optional)"
                maxLength={300}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {uploadError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                ⚠️ {uploadError}
              </div>
            )}

            <button
              type="submit"
              disabled={isUploading || !selectedFile}
              className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-sm py-3.5 px-5 rounded-xl shadow-sm transition cursor-pointer"
            >
              {isUploading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Nachweis wird hochgeladen...</span>
                </>
              ) : (
                <span>✓ Zahlungsnachweis senden &amp; Bestellung bestätigen</span>
              )}
            </button>
          </form>

          {onCancel && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={onCancel}
                className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
              >
                Abbrechen und zur Kasse zurückkehren
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
