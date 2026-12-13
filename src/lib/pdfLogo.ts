import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import prisma from '@/lib/prisma';

function isPngOrJpeg(buf: Buffer): boolean {
  if (!buf || buf.length < 4) return false;
  // PNG magic bytes: 89 50 4E 47
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  // JPEG magic bytes: FF D8 FF
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return isPng || isJpeg;
}

/**
 * Converts WebP / AVIF / SVG / GIF image buffers into PNG so PDFKit can always embed them cleanly.
 * (PDFKit natively supports only PNG and JPEG — WebP logos from Cloudflare R2 would otherwise throw.)
 */
export async function toPdfKitSafeImageBuffer(rawBuffer: Buffer): Promise<Buffer | null> {
  if (!rawBuffer || rawBuffer.length === 0) return null;
  if (isPngOrJpeg(rawBuffer)) return rawBuffer;
  try {
    return await sharp(rawBuffer).png().toBuffer();
  } catch (err) {
    console.warn('[pdfLogo] Failed to convert logo buffer to PNG:', err);
    return null;
  }
}

/**
 * Fetches the active store logo (from DB settings on R2/CDN or local public/ fallback)
 * and guarantees a PDFKit-compatible PNG/JPEG buffer.
 */
export async function resolveStoreLogoForPdf(): Promise<Buffer | null> {
  try {
    const logoSettings = await prisma.setting.findMany({
      where: { key: { in: ['HEADER_LOGO_IMAGE', 'STYLE2_LOGO', 'FOOTER_LOGO_IMAGE'] } },
    });
    const sMap = logoSettings.reduce(
      (acc, s) => ({ ...acc, [s.key]: s.value }),
      {} as Record<string, string>
    );

    const candidates = [sMap.HEADER_LOGO_IMAGE, sMap.STYLE2_LOGO, sMap.FOOTER_LOGO_IMAGE].filter(
      (u): u is string => Boolean(u && /^https?:\/\//i.test(u))
    );

    for (const url of candidates) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          const raw = Buffer.from(await res.arrayBuffer());
          const safe = await toPdfKitSafeImageBuffer(raw);
          if (safe) return safe;
        }
      } catch {
        // try next candidate
      }
    }
  } catch {
    // ignore DB errors and fall back to local files
  }

  const candidatePaths = [
    path.join(process.cwd(), 'public', 'logo.png'),
    path.join(process.cwd(), 'public', 'logo-flame.png'),
    path.join(process.cwd(), 'public', 'logo.jpg'),
  ];
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(/*turbopackIgnore: true*/ p)) {
        const raw = fs.readFileSync(/*turbopackIgnore: true*/ p);
        const safe = await toPdfKitSafeImageBuffer(raw);
        if (safe) return safe;
      }
    } catch {
      // ignore
    }
  }

  return null;
}
