// import { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  QrCode,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useToast } from './ToastContext';
import { useMemo, useState } from 'react';

// Put gesgar.png inside your project's public folder.
const LOGO_PATH = '/gesgar.png';

export interface QrApplicantSummary {
  id: string;
  fullName: string;
  referenceCode: string;
  jobTitle: string;
  nationality: string;
  jobCategory?: string;
}

interface ApplicantQrModalProps {
  applicant: QrApplicantSummary | null;
  onClose: () => void;
}

interface QrModules {
  size: number;
  cells: { r: number; c: number }[];
  cutoutHalf: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

function buildQrModules(scanUrl: string): QrModules {
  const qr = QRCode.create(scanUrl, { errorCorrectionLevel: 'H' });
  const size = qr.modules.size;
  const center = (size - 1) / 2;
  const cutoutHalf = Math.max(2, Math.floor(size * 0.11));
  const cells: { r: number; c: number }[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      // Leave a clear square in the center for the logo.
      if (
        Math.abs(r - center) <= cutoutHalf &&
        Math.abs(c - center) <= cutoutHalf
      ) {
        continue;
      }

      if (qr.modules.get(r, c)) {
        cells.push({ r, c });
      }
    }
  }

  return { size, cells, cutoutHalf };
}

/**
 * Loads the logo as a data URL.
 * Embedding it this way makes the downloaded SVG self-contained,
 * so the logo still appears when the SVG is opened on another computer.
 */
async function loadLogoDataUrl(): Promise<string> {
  const response = await fetch(LOGO_PATH);

  if (!response.ok) {
    throw new Error(`Could not load logo: ${LOGO_PATH}`);
  }

  const blob = await response.blob();

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not convert logo to a data URL'));
      }
    };

    reader.onerror = () => reject(new Error('Could not read logo file'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode logo image'));
    image.src = dataUrl;
  });
}

function buildBrandedSvgString(
  applicant: QrApplicantSummary,
  scanUrl: string,
  logoDataUrl: string,
): string {
  const { size, cells, cutoutHalf } = buildQrModules(scanUrl);

  const qrAreaSize = 236;
  const qrOriginX = 92;
  const qrOriginY = 122;
  const quietModules = 2;
  const totalModules = size + quietModules * 2;
  const cellPx = qrAreaSize / totalModules;

  const rects = cells
    .map(({ r, c }) => {
      const x = (qrOriginX + (c + quietModules) * cellPx).toFixed(2);
      const y = (qrOriginY + (r + quietModules) * cellPx).toFixed(2);
      const w = (cellPx + 0.08).toFixed(2);

      return `<rect x="${x}" y="${y}" width="${w}" height="${w}" fill="#0f172a"/>`;
    })
    .join('');

  const emblemSize = (cutoutHalf * 2 + 1) * cellPx * 0.78;
  const emblemX = qrOriginX + qrAreaSize / 2 - emblemSize / 2;
  const emblemY = qrOriginY + qrAreaSize / 2 - emblemSize / 2;
  const padSize = emblemSize + 8;
  const padX = qrOriginX + qrAreaSize / 2 - padSize / 2;
  const padY = qrOriginY + qrAreaSize / 2 - padSize / 2;

  const safeName = escapeXml(truncateText(applicant.fullName, 28));
  const safeTitle = escapeXml(truncateText(applicant.jobTitle, 38));
  const safeMeta = escapeXml(
    `${applicant.referenceCode} · ${applicant.nationality}`,
  );
  const safeReference = escapeXml(applicant.referenceCode);
  const safeUrl = escapeXml(
    truncateText(scanUrl.replace(/^https?:\/\//i, ''), 44),
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="420" height="530" viewBox="0 0 420 530">
  <rect width="420" height="530" rx="16" fill="#ffffff"/>
  <rect x="0.5" y="0.5" width="419" height="529" rx="15.5" fill="none" stroke="#e2e8f0"/>
  <path d="M0 16C0 7.163 7.163 0 16 0H404C412.837 0 420 7.163 420 16V88H0V16Z" fill="#0f172a"/>
  <rect x="0" y="86" width="420" height="3" fill="#9f8e3e"/>

  <image href="${logoDataUrl}" x="24" y="24" width="40" height="40" preserveAspectRatio="xMidYMid meet"/>
  <text x="76" y="42" fill="#ffffff" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="19" font-weight="700" letter-spacing="-0.3">Gesgar</text>
  <text x="76" y="60" fill="#d8c97e" font-family="DM Sans, system-ui, sans-serif" font-size="11" font-weight="600" letter-spacing="0.4">Verified Candidate Dossier</text>
  <text x="396" y="49" text-anchor="end" fill="#cbd5e1" font-family="JetBrains Mono, ui-monospace, monospace" font-size="11" font-weight="600">${safeReference}</text>

  <rect x="76" y="108" width="268" height="264" rx="12" fill="#ffffff" stroke="#9f8e3e" stroke-opacity="0.45" stroke-width="1.5"/>
  ${rects}
  <rect x="${padX.toFixed(2)}" y="${padY.toFixed(2)}" width="${padSize.toFixed(2)}" height="${padSize.toFixed(2)}" rx="8" fill="#ffffff"/>
  <image href="${logoDataUrl}" x="${emblemX.toFixed(2)}" y="${emblemY.toFixed(2)}" width="${emblemSize.toFixed(2)}" height="${emblemSize.toFixed(2)}" preserveAspectRatio="xMidYMid meet"/>

  <text x="210" y="410" text-anchor="middle" fill="#0f172a" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="18" font-weight="700">${safeName}</text>
  <text x="210" y="433" text-anchor="middle" fill="#334155" font-family="DM Sans, system-ui, sans-serif" font-size="12.5" font-weight="500">${safeTitle}</text>
  <text x="210" y="454" text-anchor="middle" fill="#64748b" font-family="JetBrains Mono, ui-monospace, monospace" font-size="11">${safeMeta}</text>
  <line x1="36" y1="476" x2="384" y2="476" stroke="#e2e8f0" stroke-width="1"/>
  <text x="210" y="497" text-anchor="middle" fill="#7d6e2c" font-family="DM Sans, system-ui, sans-serif" font-size="11" font-weight="600">Scan QR to view live employee profile</text>
  <text x="210" y="513" text-anchor="middle" fill="#94a3b8" font-family="JetBrains Mono, ui-monospace, monospace" font-size="9.5">${safeUrl}</text>
</svg>`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function downloadBrandedQrPng(
  applicant: QrApplicantSummary,
  scanUrl: string,
) {
  const scale = 2;
  const width = 420;
  const height = 530;

  // Load the logo before drawing anything onto the canvas.
  const logoDataUrl = await loadLogoDataUrl();
  const logoImage = await loadImage(logoDataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.scale(scale, scale);

  // Card background
  drawRoundedRect(ctx, 0, 0, width, height, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Top dark header with gold divider
  ctx.save();
  drawRoundedRect(ctx, 0, 0, width, height, 16);
  ctx.clip();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, 86);
  ctx.fillStyle = '#9f8e3e';
  ctx.fillRect(0, 86, width, 3);
  ctx.restore();

  // Actual logo in the header
  ctx.drawImage(logoImage, 24, 24, 40, 40);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Gesgar', 76, 43);

  ctx.fillStyle = '#d8c97e';
  ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Verified Candidate Dossier', 76, 61);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(applicant.referenceCode, 396, 49);

  // QR outer gold frame
  drawRoundedRect(ctx, 76, 108, 268, 264, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = 'rgba(159, 142, 62, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // QR modules
  const { size, cells, cutoutHalf } = buildQrModules(scanUrl);
  const qrAreaSize = 236;
  const qrOriginX = 92;
  const qrOriginY = 122;
  const quietModules = 2;
  const totalModules = size + quietModules * 2;
  const cellPx = qrAreaSize / totalModules;

  ctx.fillStyle = '#0f172a';
  for (const { r, c } of cells) {
    const x = qrOriginX + (c + quietModules) * cellPx;
    const y = qrOriginY + (r + quietModules) * cellPx;
    ctx.fillRect(x, y, cellPx + 0.25, cellPx + 0.25);
  }

  // White backing behind the center logo
  const emblemSize = (cutoutHalf * 2 + 1) * cellPx * 0.78;
  const padSize = emblemSize + 8;
  const emblemX = qrOriginX + qrAreaSize / 2 - emblemSize / 2;
  const emblemY = qrOriginY + qrAreaSize / 2 - emblemSize / 2;

  drawRoundedRect(
    ctx,
    qrOriginX + qrAreaSize / 2 - padSize / 2,
    qrOriginY + qrAreaSize / 2 - padSize / 2,
    padSize,
    padSize,
    8,
  );
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Actual logo in the center of the QR code
  ctx.drawImage(logoImage, emblemX, emblemY, emblemSize, emblemSize);

  // Candidate identity footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(applicant.fullName, 28), 210, 410);

  ctx.fillStyle = '#334155';
  ctx.font = '500 12.5px "DM Sans", system-ui, sans-serif';
  ctx.fillText(truncateText(applicant.jobTitle, 38), 210, 433);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(
    `${applicant.referenceCode} · ${applicant.nationality}`,
    210,
    454,
  );

  // Bottom divider and scan hint
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(36, 476);
  ctx.lineTo(384, 476);
  ctx.stroke();

  ctx.fillStyle = '#7d6e2c';
  ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Scan QR to view live employee profile', 210, 497);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 9.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(
    truncateText(scanUrl.replace(/^https?:\/\//i, ''), 44),
    210,
    513,
  );

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png');
  });

  if (!blob) throw new Error('PNG export failed');

  const safeRef = (applicant.referenceCode || applicant.id).replace(
    /[^A-Za-z0-9_-]/g,
    '-',
  );
  const downloadUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = downloadUrl;
  anchor.download = `gesgar-qr-${safeRef}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(downloadUrl);
}

export function ApplicantQrModal({
  applicant,
  onClose,
}: ApplicantQrModalProps) {
  const { pushToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [downloadingSvg, setDownloadingSvg] = useState(false);

  const scanPath = applicant ? `/employee/${applicant.id}` : '';

  const scanUrl = useMemo(() => {
    if (!applicant) return '';

    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';

    return `${origin}${scanPath}`;
  }, [applicant, scanPath]);

  const qrMatrix = useMemo(() => {
    if (!scanUrl) return null;
    return buildQrModules(scanUrl);
  }, [scanUrl]);

  if (!applicant || !qrMatrix) return null;

  const quietModules = 2;
  const totalModules = qrMatrix.size + quietModules * 2;
  const qrArea = 220;
  const cellPx = qrArea / totalModules;
  const emblemSize =
    (qrMatrix.cutoutHalf * 2 + 1) * cellPx * 0.78;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(scanUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);

      pushToast({
        variant: 'success',
        title: 'Employee QR link copied',
        description: scanUrl,
      });
    } catch {
      pushToast({
        variant: 'error',
        title: 'Copy failed',
        description: 'Could not copy the employee QR link.',
      });
    }
  };

  const handleDownloadPng = async () => {
    setDownloadingPng(true);

    try {
      await downloadBrandedQrPng(applicant, scanUrl);

      pushToast({
        variant: 'success',
        title: 'Branded candidate QR downloaded',
        description: `Saved PNG badge for ${applicant.fullName}.`,
      });
    } catch (error) {
      console.error('PNG QR export failed:', error);

      pushToast({
        variant: 'error',
        title: 'Download failed',
        description:
          'Could not export PNG QR badge. Check that public/gesgar.png exists.',
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleDownloadSvg = async () => {
    setDownloadingSvg(true);

    try {
      const logoDataUrl = await loadLogoDataUrl();
      const svg = buildBrandedSvgString(
        applicant,
        scanUrl,
        logoDataUrl,
      );

      const blob = new Blob([svg], {
        type: 'image/svg+xml;charset=utf-8',
      });

      const safeRef = (applicant.referenceCode || applicant.id).replace(
        /[^A-Za-z0-9_-]/g,
        '-',
      );
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');

      anchor.href = downloadUrl;
      anchor.download = `gesgar-qr-${safeRef}.svg`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(downloadUrl);

      pushToast({
        variant: 'success',
        title: 'Branded vector QR downloaded',
        description: `Saved SVG badge for ${applicant.fullName}.`,
      });
    } catch (error) {
      console.error('SVG QR export failed:', error);

      pushToast({
        variant: 'error',
        title: 'SVG download failed',
        description:
          'Could not export SVG. Check that public/gesgar.png exists.',
      });
    } finally {
      setDownloadingSvg(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden my-6">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#9f8e3e]" />
            <h3
              id="qr-modal-title"
              className="text-sm font-semibold text-slate-900"
            >
              Branded Employee QR Pass
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-800"
            aria-label="Close QR modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Branded card preview */}
          <div className="mx-auto max-w-[320px] rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="bg-slate-900 px-4 py-3 flex items-center justify-between border-b-2 border-[#9f8e3e]">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white shrink-0 overflow-hidden">
                  <img
                    src={LOGO_PATH}
                    alt="Gesgar logo"
                    className="w-full h-full object-contain"
                  />
                </span>

                <div>
                  <p className="font-display text-sm font-bold text-white leading-tight">
                    Gesgar
                  </p>
                  <p className="text-[10px] font-medium text-[#d8c97e]">
                    Verified Candidate Dossier
                  </p>
                </div>
              </div>

              <span className="font-mono tabular-nums text-[10px] font-semibold text-slate-300">
                {applicant.referenceCode}
              </span>
            </div>

            <div className="p-4 flex flex-col items-center text-center">
              <div className="p-2.5 rounded-lg border border-[#9f8e3e]/45 bg-white">
                <svg
                  width={qrArea}
                  height={qrArea}
                  viewBox={`0 0 ${qrArea} ${qrArea}`}
                  role="img"
                  aria-label={`QR code for ${applicant.fullName}`}
                  className="block"
                >
                  <rect
                    width={qrArea}
                    height={qrArea}
                    fill="#ffffff"
                  />

                  {qrMatrix.cells.map(({ r, c }) => (
                    <rect
                      key={`${r}-${c}`}
                      x={(c + quietModules) * cellPx}
                      y={(r + quietModules) * cellPx}
                      width={cellPx + 0.15}
                      height={cellPx + 0.15}
                      fill="#0f172a"
                    />
                  ))}

                  {/* White backing behind the center logo */}
                  <rect
                    x={qrArea / 2 - (emblemSize + 6) / 2}
                    y={qrArea / 2 - (emblemSize + 6) / 2}
                    width={emblemSize + 6}
                    height={emblemSize + 6}
                    rx={6}
                    fill="#ffffff"
                  />

                  {/* Actual image in the center of the QR code */}
                  <image
                    href={LOGO_PATH}
                    x={qrArea / 2 - emblemSize / 2}
                    y={qrArea / 2 - emblemSize / 2}
                    width={emblemSize}
                    height={emblemSize}
                    preserveAspectRatio="xMidYMid meet"
                  />
                </svg>
              </div>

              <p className="mt-3 font-display text-sm font-bold text-slate-900">
                {applicant.fullName}
              </p>
              <p className="text-xs font-medium text-slate-600">
                {applicant.jobTitle}
              </p>
              <p className="mt-0.5 font-mono tabular-nums text-[11px] text-slate-500">
                {applicant.referenceCode} · {applicant.nationality}
              </p>

              <div className="w-full mt-3 pt-2.5 border-t border-slate-200">
                <p className="text-[11px] font-medium text-[#7d6e2c]">
                  Scan QR to view live employee profile
                </p>
              </div>
            </div>
          </div>

          {/* Scan URL and actions */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-50 border border-slate-200">
              <span className="font-mono text-[11px] text-slate-600 truncate">
                {scanUrl}
              </span>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copied ? 'Copied' : 'Copy'}
                </button>

                <Link
                  to={scanPath}
                  onClick={onClose}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                  title="Preview scan destination"
                >
                  <ExternalLink className="w-3 h-3" />
                  Test
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={downloadingPng}
                onClick={() => void handleDownloadPng()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 disabled:opacity-60 rounded-md whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingPng ? 'Exporting...' : 'Download PNG'}
              </button>

              <button
                type="button"
                disabled={downloadingSvg}
                onClick={() => void handleDownloadSvg()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-md whitespace-nowrap transition-colors"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                {downloadingSvg ? 'Exporting...' : 'Download SVG'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
