import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import type {
  Applicant,
  ApplicantDocument,
  AppNotification,
  AuditEvent,
  AuthUser,
  DocumentType,
  NotificationType,
  ParsedCvData,
  ParsedTravelDocumentData,
  PartnerAgency,
  PartnerPickRecord,
  PlacementStatus,
  UserRole,
} from './src/types';

const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const PRESIGN_SECRET = crypto.randomBytes(32).toString('hex');
const ROOT_DIR = process.cwd();
const IMAGES_DIR = path.resolve(ROOT_DIR, 'src/assets/images');
const VIDEO_SEED_DIR = path.resolve(ROOT_DIR, 'storage_seed');
const UPLOAD_DIR = path.resolve('/tmp', 'meridian_uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// ============================================================================
// Password Hashing & JWT Helpers
// ============================================================================
interface StoredUser extends AuthUser {
  passwordSalt: string;
  passwordHash: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt?: string;
  lastLoginAt?: string | null;
}

function sanitizeAgencyLogoUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.length <= 2_100_000 ? trimmed : undefined;
  }
  return undefined;
}

function getAgencyLogoUrl(agencyId?: string | null): string | undefined {
  if (!agencyId) return undefined;
  return AGENCIES.find((a) => a.id === agencyId)?.logoUrl;
}

function toPublicUser(u: StoredUser): AuthUser & {
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt?: string;
  lastLoginAt?: string | null;
} {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    agencyId: u.agencyId,
    agencyName: u.agencyName,
    agencyLogoUrl: getAgencyLogoUrl(u.agencyId),
    status: u.status,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt ?? null,
  };
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  fullName: string;
  agencyId?: string;
  agencyName?: string;
  type: 'access' | 'refresh';
  exp: number;
}

function signJwt(payload: Omit<JwtPayload, 'exp'>, ttlSeconds: number): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = base64UrlEncode(JSON.stringify({ ...payload, exp }));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest(),
  );
  return `${header}.${body}.${signature}`;
}

function verifyJwt(token: string): JwtPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest(),
  );
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(base64UrlDecode(body)) as JwtPayload;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function signPresignedToken(payload: Record<string, unknown>, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const encoded = base64UrlEncode(JSON.stringify({ ...payload, exp }));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', PRESIGN_SECRET).update(encoded).digest(),
  );
  return `${encoded}.${sig}`;
}

function verifyPresignedToken<T extends { exp: number }>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = base64UrlEncode(
    crypto.createHmac('sha256', PRESIGN_SECRET).update(encoded).digest(),
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as T;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hoursFromNowIso(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

const ALLOWED_CV_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function normalizeCvDateToIso(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const monthNames: Record<string, string> = {
    JAN: '01',
    JANUARY: '01',
    FEB: '02',
    FEBRUARY: '02',
    MAR: '03',
    MARCH: '03',
    APR: '04',
    APRIL: '04',
    MAY: '05',
    JUN: '06',
    JUNE: '06',
    JUL: '07',
    JULY: '07',
    AUG: '08',
    AUGUST: '08',
    SEP: '09',
    SEPT: '09',
    SEPTEMBER: '09',
    OCT: '10',
    OCTOBER: '10',
    NOV: '11',
    NOVEMBER: '11',
    DEC: '12',
    DECEMBER: '12',
  };
  const dMonY = /^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{4})$/.exec(trimmed);
  if (dMonY) {
    const m = monthNames[dMonY[2].toUpperCase()];
    if (m) return `${dMonY[3]}-${m}-${dMonY[1].padStart(2, '0')}`;
  }
  const monDY = /^([A-Za-z]{3,9})[\s/-]+(\d{1,2})[\s,/-]+(\d{4})$/.exec(trimmed);
  if (monDY) {
    const m = monthNames[monDY[1].toUpperCase()];
    if (m) return `${monDY[3]}-${m}-${monDY[2].padStart(2, '0')}`;
  }
  return undefined;
}

function parseMrzDateToIso(yymmdd: string, pivotYear = 2000): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const year = pivotYear + yy;
  return `${year}-${mm}-${dd}`;
}

function mapCvLanguageProficiency(
  raw?: string,
): 'BASIC' | 'CONVERSATIONAL' | 'FLUENT' | 'NATIVE' {
  const val = String(raw || '').toUpperCase().trim();
  if (val.includes('NATIVE')) return 'NATIVE';
  if (val.includes('FLUENT') || val.includes('VERY GOOD') || val.includes('EXCELLENT')) return 'FLUENT';
  if (val.includes('FAIR') || val.includes('GOOD') || val.includes('INTERMEDIATE')) return 'CONVERSATIONAL';
  return 'BASIC';
}

function mapCvJobCategory(postApplied?: string, skills: string[] = []): string {
  const upper = String(postApplied || '').toUpperCase();
  if (upper.includes('ELDER')) return 'Housekeeper & Elderly Care';
  if (upper.includes('VILLA') || upper.includes('ESTATE')) return 'Villa & Estate Housekeeping';
  if (upper.includes('NANNY') || upper.includes('BABY') || upper.includes('CHILD')) {
    return 'Housekeeper & Childcare';
  }
  if (upper.includes('GENERAL') || upper.includes('CLEANER')) return 'General Housekeeping';
  if (
    skills.some((s) => /baby|child/i.test(s)) &&
    !upper.includes('HOUSE MAID') &&
    !upper.includes('HOUSEMAID')
  ) {
    return 'Housekeeper & Childcare';
  }
  return 'Live-In Housemaid';
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function pngCrc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = PNG_CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(pngCrc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePdfImageToPng(
  width: number,
  height: number,
  kind: number,
  raw: Uint8Array | Uint8ClampedArray,
): Buffer | null {
  const expectedRgb = width * height * 3;
  const expectedRgba = width * height * 4;
  const expectedGray = width * height;

  let channels = 0;
  let colorType = 2;
  if (kind === 3 && raw.length >= expectedRgba) {
    channels = 4;
    colorType = 6;
  } else if (kind === 2 && raw.length >= expectedRgb) {
    channels = 3;
    colorType = 2;
  } else if (raw.length >= expectedGray && kind !== 1) {
    channels = 1;
    colorType = 0;
  } else {
    return null;
  }

  const stride = width * channels;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const destRow = y * (stride + 1);
    scanlines[destRow] = 0;
    const srcStart = y * stride;
    Buffer.from(raw.buffer, raw.byteOffset + srcStart, stride).copy(scanlines, destRow + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(scanlines);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function extractPortraitPhotoFromPdf(
  pdfBuffer: Buffer,
  fileName: string,
): Promise<{ photoBase64: string; photoMimeType: string; photoFileName: string } | null> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(pdfBuffer),
      useSystemFonts: true,
      disableFontFace: true,
    });
    const doc = await loadingTask.promise;

    interface PdfPhotoCandidate {
      width: number;
      height: number;
      kind: number;
      data: Uint8Array | Uint8ClampedArray;
      score: number;
    }

    const candidates: PdfPhotoCandidate[] = [];
    const maxPages = Math.min(doc.numPages, 2);

    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const opList = await page.getOperatorList();
      const seen = new Set<string>();

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        if (
          fn !== pdfjsLib.OPS.paintImageXObject &&
          fn !== pdfjsLib.OPS.paintInlineImageXObject
        ) {
          continue;
        }
        const arg = opList.argsArray[i]?.[0];
        let imgObj: {
          width?: number;
          height?: number;
          kind?: number;
          data?: Uint8Array | Uint8ClampedArray;
        } | null = null;

        if (typeof arg === 'string') {
          if (seen.has(arg)) continue;
          seen.add(arg);
          imgObj = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(null), 1500);
            try {
              page.objs.get(arg, (resolved: unknown) => {
                clearTimeout(timer);
                resolve((resolved as typeof imgObj) || null);
              });
            } catch {
              clearTimeout(timer);
              resolve(null);
            }
          });
        } else if (arg && typeof arg === 'object') {
          imgObj = arg as typeof imgObj;
        }

        if (!imgObj || !imgObj.data || !imgObj.width || !imgObj.height) continue;
        if (imgObj.width < 80 || imgObj.height < 80) continue;

        const aspect = imgObj.width / imgObj.height;
        // Skip wide header/footer banners or logos (e.g. Gesgar 1000x273 logo)
        if (aspect > 1.55 || aspect < 0.35) continue;

        // Prefer passport/headshot ratio (~0.75 to ~1.15) over tall full-body cutouts (~0.63)
        const headshotDistance = Math.abs(aspect - 0.95);
        const headshotBonus = aspect >= 0.72 && aspect <= 1.35 ? 0 : 1.0;
        const score = headshotDistance + headshotBonus;

        candidates.push({
          width: imgObj.width,
          height: imgObj.height,
          kind: imgObj.kind ?? 2,
          data: imgObj.data,
          score,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.score - b.score);

    for (const candidate of candidates) {
      const pngBuffer = encodePdfImageToPng(
        candidate.width,
        candidate.height,
        candidate.kind,
        candidate.data,
      );
      if (pngBuffer) {
        const stem = path
          .basename(fileName, path.extname(fileName))
          .replace(/[^a-zA-Z0-9_-]/g, '_');
        return {
          photoBase64: pngBuffer.toString('base64'),
          photoMimeType: 'image/png',
          photoFileName: `${stem}_photo.png`,
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function extractApplicantFromPdfText(
  pdfBuffer: Buffer,
  fileName: string,
): Promise<ParsedCvData | null> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    useSystemFonts: true,
    disableFontFace: true,
  });
  const doc = await loadingTask.promise;

  interface PdfWord {
    x: number;
    y: number;
    text: string;
  }

  const allWords: PdfWord[] = [];
  const plainLines: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const rowBuckets = new Map<number, Array<{ x: number; text: string }>>();

    for (const rawItem of content.items as Array<{ str?: string; transform?: number[] }>) {
      const str = (rawItem.str || '').trim();
      if (!str || !Array.isArray(rawItem.transform)) continue;
      const x = Math.round(rawItem.transform[4]);
      const y = Math.round(rawItem.transform[5] / 4) * 4 + (doc.numPages - p) * 1000;
      allWords.push({ x, y, text: str });
      if (!rowBuckets.has(y)) rowBuckets.set(y, []);
      rowBuckets.get(y)!.push({ x, text: str });
    }

    const sortedYs = Array.from(rowBuckets.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const rowText = rowBuckets
        .get(y)!
        .sort((a, b) => a.x - b.x)
        .map((w) => w.text)
        .join(' ');
      if (rowText.trim()) plainLines.push(rowText.trim());
    }
  }

  const fullText = plainLines.join('\n');
  if (allWords.length === 0 || fullText.trim().length < 20) {
    return null;
  }

  const isGesgarForm =
    /application for employment/i.test(fullText) ||
    (/reference no\./i.test(fullText) && /passport/i.test(fullText));

  if (isGesgarForm) {
    const isAsciiText = (t: string) => /[A-Za-z0-9]/.test(t) && !/[\u0600-\u06FF\uE000-\uF8FF]/.test(t);

    const findRightValueForLabel = (
      labelRegex: RegExp,
      minX: number,
      maxX: number,
      yTolerance = 8,
    ): string | undefined => {
      const labelWord = allWords.find((w) => w.x < minX && labelRegex.test(w.text));
      if (!labelWord) return undefined;
      const candidates = allWords
        .filter(
          (w) =>
            Math.abs(w.y - labelWord.y) <= yTolerance &&
            w.x >= minX &&
            w.x < maxX &&
            isAsciiText(w.text),
        )
        .sort((a, b) => a.x - b.x);
      return candidates.length > 0 ? candidates.map((c) => c.text).join(' ').trim() : undefined;
    };

    const findInSection = (
      labelRegex: RegExp,
      labelMinX: number,
      labelMaxX: number,
      valMinX: number,
      valMaxX: number,
      yTolerance = 8,
    ): string | undefined => {
      const labelWord = allWords.find(
        (w) => w.x >= labelMinX && w.x < labelMaxX && labelRegex.test(w.text),
      );
      if (!labelWord) return undefined;
      const candidates = allWords
        .filter(
          (w) =>
            Math.abs(w.y - labelWord.y) <= yTolerance &&
            w.x >= valMinX &&
            w.x < valMaxX &&
            isAsciiText(w.text),
        )
        .sort((a, b) => a.x - b.x);
      return candidates.length > 0 ? candidates.map((c) => c.text).join(' ').trim() : undefined;
    };

    const referenceCode = findRightValueForLabel(/^Reference No\.?$/i, 140, 380);
    const postApplied = findRightValueForLabel(/^Post Applied For/i, 140, 380) || 'HOUSE MAID';
    const monthlySalary = findRightValueForLabel(/^Monthly Salary/i, 140, 380);
    const contractPeriod = findRightValueForLabel(/^Contract Period/i, 140, 380);

    const phoneWord = allWords.find((w) => w.x < 135 && /^Phone No\.?$/i.test(w.text));
    let phone: string | undefined;
    let fullName: string | undefined;
    if (phoneWord) {
      const rowItems = allWords
        .filter((w) => Math.abs(w.y - phoneWord.y) <= 8 && w.x >= 135 && isAsciiText(w.text))
        .sort((a, b) => a.x - b.x);
      const phoneItem = rowItems.find((r) => /^\+?[\d\s-]{6,}$/.test(r.text) && r.x < 340);
      if (phoneItem) phone = phoneItem.text.trim();
      const nameItems = rowItems.filter((r) => r !== phoneItem && r.x >= 300);
      if (nameItems.length > 0) {
        fullName = nameItems.map((n) => n.text).join(' ').trim();
      }
    }

    const nationality = findInSection(/^Nationality$/i, 0, 140, 130, 240) || 'Ethiopia';
    const religion = findInSection(/^Religion$/i, 0, 140, 130, 240);
    const dobRaw = findInSection(/^Date of Birth$/i, 0, 140, 130, 240);
    const placeOfBirth = findInSection(/^Place of Birth$/i, 0, 140, 130, 240);
    const ageRaw = findInSection(/^Age$/i, 0, 140, 130, 240);
    const address = findInSection(/^Address$/i, 0, 140, 130, 240);
    const maritalStatus = findInSection(/^Marital Status$/i, 0, 140, 130, 240);
    const childrenRaw = findInSection(/^No\.? of Children$/i, 0, 140, 130, 240);
    const heightRaw = findInSection(/^Height$/i, 0, 140, 130, 240);
    const weightRaw = findInSection(/^Weight$/i, 0, 140, 130, 240);

    const englishRaw = findInSection(/^English$/i, 0, 140, 130, 240);
    const arabicRaw = findInSection(/^Arabic$/i, 0, 140, 130, 240);
    const educationRaw = findInSection(/^Education$/i, 0, 140, 130, 240);
    const expPeriodRaw = findInSection(/^Period$/i, 0, 140, 130, 250);

    const passportNumber = findInSection(/^Passport No\.?$/i, 290, 410, 390, 520);
    const passportIssueRaw = findInSection(/^Issue Date$/i, 290, 410, 390, 520);
    const passportPlaceOfIssue = findInSection(/^Place of Issue$/i, 290, 410, 390, 520);
    const passportExpiryRaw = findInSection(/^Expiry Date$/i, 290, 410, 390, 520);

    const skillDefs: Array<{ regex: RegExp; label: string }> = [
      { regex: /^Co+cking$/i, label: 'Cooking' },
      { regex: /^Cleaning$/i, label: 'Cleaning' },
      { regex: /^Washing$/i, label: 'Washing' },
      { regex: /^Ironing$/i, label: 'Ironing' },
      { regex: /^Baby Sitting$/i, label: 'Baby Sitting' },
      { regex: /^Children Care$/i, label: 'Children Care' },
      { regex: /^Arabic Cooking$/i, label: 'Arabic Cooking' },
      { regex: /^Sewing$/i, label: 'Sewing' },
    ];
    const skills: string[] = [];
    for (const s of skillDefs) {
      const val = findInSection(s.regex, 0, 150, 145, 245);
      if (val && /^YES/i.test(val)) {
        skills.push(s.label);
      }
    }

    const languages: ParsedCvData['languages'] = [];
    if (englishRaw) {
      languages.push({ language: 'English', proficiency: mapCvLanguageProficiency(englishRaw) });
    }
    if (arabicRaw) {
      languages.push({ language: 'Arabic', proficiency: mapCvLanguageProficiency(arabicRaw) });
    }
    if (languages.length === 0) {
      languages.push({ language: 'English', proficiency: 'BASIC' });
    }

    let experienceYears = 0;
    if (expPeriodRaw) {
      const expMatch = /(\d+)/.exec(expPeriodRaw);
      if (expMatch) experienceYears = Number(expMatch[1]);
    }

    const preferredCountries =
      monthlySalary && /SR|SAR/i.test(monthlySalary)
        ? ['Saudi Arabia', 'UAE']
        : ['UAE', 'Saudi Arabia'];

    const ageNum = ageRaw ? Number(ageRaw) : undefined;
    const childrenNum = childrenRaw !== undefined ? Number(childrenRaw) : undefined;
    const heightNum = heightRaw ? Number(heightRaw) : undefined;
    const weightNum = weightRaw ? Number(weightRaw) : undefined;
    const resolvedSkills = skills.length > 0 ? skills : ['Cleaning', 'Housekeeping'];
    const jobCategory = mapCvJobCategory(postApplied, resolvedSkills);
    const educationLevel = educationRaw
      ? educationRaw.charAt(0).toUpperCase() + educationRaw.slice(1).toLowerCase()
      : 'Primary';

    const bio = `${nationality} ${postApplied.toLowerCase()} applicant (${educationLevel} education) skilled in ${resolvedSkills.join(', ')}. Ready for a ${contractPeriod || '2 Years'} overseas household placement${monthlySalary ? ` at ${monthlySalary}` : ''}.`;

    return {
      referenceCode,
      fullName: fullName || path.basename(fileName, path.extname(fileName)),
      age: Number.isFinite(ageNum) ? ageNum : undefined,
      gender: 'FEMALE',
      nationality,
      religion,
      dateOfBirth: normalizeCvDateToIso(dobRaw),
      placeOfBirth,
      address,
      maritalStatus,
      childrenCount: Number.isFinite(childrenNum) ? childrenNum : undefined,
      heightCm: Number.isFinite(heightNum) ? heightNum : undefined,
      weightKg: Number.isFinite(weightNum) ? weightNum : undefined,
      phone,
      jobCategory,
      jobTitle: postApplied,
      experienceYears,
      educationLevel,
      contractPeriod,
      monthlySalary: monthlySalary || 'Negotiable',
      passportNumber,
      passportIssueDate: normalizeCvDateToIso(passportIssueRaw),
      passportPlaceOfIssue,
      passportExpiryDate: normalizeCvDateToIso(passportExpiryRaw),
      skills: resolvedSkills,
      languages,
      preferredCountries,
      bio,
    };
  }

  // Generic text-based CV PDF extraction fallback
  const emailMatch = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(fullText);
  const phoneMatch = /(?:\+?\d[\d\s()-]{7,}\d)/.exec(fullText);
  const passportMatch = /(?:Passport\s*(?:No\.?|Number|#)?[:\s]*)([A-Z0-9]{6,12})/i.exec(fullText);
  const nameLine = plainLines.find(
    (l) => l.length >= 4 && l.length <= 60 && /^[A-Za-z\s.'-]+$/.test(l),
  );
  const knownSkills = [
    'Cooking',
    'Cleaning',
    'Washing',
    'Ironing',
    'Baby Sitting',
    'Children Care',
    'Elderly Care',
    'Laundry',
    'Housekeeping',
  ].filter((skill) => new RegExp(skill, 'i').test(fullText));

  const salaryLabelMatch = /(?:Monthly\s*Salary|Salary)\s*[:\-]?\s*([\d,]+\s*(?:SR|SAR|AED|QAR|KWD|OMR|BHD|SGD))/i.exec(
    fullText,
  ) || /([\d,]+\s*(?:SR|SAR|AED|QAR|KWD|OMR|BHD|SGD))/i.exec(fullText);

  return {
    fullName: nameLine || path.basename(fileName, path.extname(fileName)),
    gender: 'FEMALE',
    nationality: /Ethiopia/i.test(fullText)
      ? 'Ethiopia'
      : /Philippines/i.test(fullText)
        ? 'Philippines'
        : 'Ethiopia',
    email: emailMatch?.[0],
    phone: phoneMatch?.[0]?.trim(),
    jobCategory: mapCvJobCategory(fullText, knownSkills),
    jobTitle: /house\s*maid|housemaid/i.test(fullText) ? 'House Maid' : 'Housekeeper',
    experienceYears: 0,
    educationLevel: /secondary|high school/i.test(fullText) ? 'Secondary' : 'Primary',
    monthlySalary: salaryLabelMatch?.[1]?.trim() || 'Negotiable',
    passportNumber: passportMatch?.[1],
    skills: knownSkills.length > 0 ? knownSkills : ['Cleaning', 'Housekeeping'],
    languages: [{ language: 'English', proficiency: 'BASIC' }],
    preferredCountries: ['Saudi Arabia', 'UAE'],
    bio: plainLines.slice(0, 4).join(' ').slice(0, 260),
  };
}

async function extractApplicantFromCv(params: {
  mimeType: string;
  dataBase64: string;
  fileName: string;
}): Promise<ParsedCvData> {
  const pdfPhotoPromise =
    params.mimeType === 'application/pdf'
      ? extractPortraitPhotoFromPdf(Buffer.from(params.dataBase64, 'base64'), params.fileName)
      : Promise.resolve(null);

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    if (params.mimeType === 'application/pdf') {
      const [pdfParsed, extractedPhoto] = await Promise.all([
        extractApplicantFromPdfText(Buffer.from(params.dataBase64, 'base64'), params.fileName),
        pdfPhotoPromise,
      ]);
      if (pdfParsed) {
        return {
          ...pdfParsed,
          ...(extractedPhoto ?? {}),
        };
      }
    }
    const err = new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to extract scanned image CVs.',
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'GEMINI_API_KEY_MISSING';
    throw err;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `You are a structured data extractor for Gesgar Foreign Employment Agency domestic worker & housemaid CVs.
Extract all applicant fields from the uploaded CV document (${params.fileName}) accurately.
Rules:
1. Dates (dateOfBirth, passportIssueDate, passportExpiryDate) MUST be converted to ISO YYYY-MM-DD format (e.g. 20/09/1999 -> 1999-09-20, 23/06/2036 -> 2036-06-23).
2. For Skills & Experience tables (e.g. Cooking, Cleaning, Washing, Ironing, Baby Sitting, Children Care, Arabic Cooking, Sewing), ONLY include skills marked YES or confirmed. Exclude any marked NO.
3. Map Post Applied For to one of these jobCategory values: "Live-In Housemaid", "General Housekeeping", "Housekeeper & Childcare", "Housekeeper & Elderly Care", "Villa & Estate Housekeeping". If Baby Sitting / Children Care is YES alongside House Maid, choose "Housekeeper & Childcare" or "Live-In Housemaid".
4. Map language ratings: POOR -> BASIC, FAIR/GOOD -> CONVERSATIONAL, VERY GOOD/FLUENT -> FLUENT, NATIVE -> NATIVE.
5. For monthlySalary take the exact monthly salary written on the CV (e.g. "1,000 SR", "1,200 AED", "1,500 SAR") without converting to USD. If salary is missing from the CV, set it to "Negotiable".
6. If work experience period is blank/empty, set experienceYears to 0.
7. If target country isn't explicitly named but salary is in SR (Saudi Riyal), include "Saudi Arabia" in preferredCountries (e.g. ["Saudi Arabia", "UAE"]).
8. Write a concise 2-sentence factual bio summarizing nationality, education, verified skills, and contract readiness.`;

  const [response, extractedPhoto] = await Promise.all([
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.dataBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            referenceCode: { type: Type.STRING },
            fullName: { type: Type.STRING },
            age: { type: Type.INTEGER },
            gender: { type: Type.STRING },
            nationality: { type: Type.STRING },
            religion: { type: Type.STRING },
            dateOfBirth: { type: Type.STRING },
            placeOfBirth: { type: Type.STRING },
            address: { type: Type.STRING },
            maritalStatus: { type: Type.STRING },
            childrenCount: { type: Type.INTEGER },
            heightCm: { type: Type.NUMBER },
            weightKg: { type: Type.NUMBER },
            phone: { type: Type.STRING },
            email: { type: Type.STRING },
            jobCategory: { type: Type.STRING },
            jobTitle: { type: Type.STRING },
            experienceYears: { type: Type.INTEGER },
            educationLevel: { type: Type.STRING },
            contractPeriod: { type: Type.STRING },
            monthlySalary: { type: Type.STRING },
            passportNumber: { type: Type.STRING },
            passportIssueDate: { type: Type.STRING },
            passportPlaceOfIssue: { type: Type.STRING },
            passportExpiryDate: { type: Type.STRING },
            skills: { type: Type.ARRAY, items: { type: Type.STRING } },
            languages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  language: { type: Type.STRING },
                  proficiency: { type: Type.STRING },
                },
              },
            },
            preferredCountries: { type: Type.ARRAY, items: { type: Type.STRING } },
            bio: { type: Type.STRING },
          },
        },
      },
    }),
    pdfPhotoPromise,
  ]);

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as Partial<ParsedCvData>;

  const normalizedGender =
    parsed.gender === 'MALE' || parsed.gender === 'FEMALE' || parsed.gender === 'OTHER'
      ? parsed.gender
      : 'FEMALE';

  const normalizedLanguages = Array.isArray(parsed.languages)
    ? parsed.languages
        .filter((l) => l && l.language)
        .map((l) => {
          const p = String(l.proficiency || 'BASIC').toUpperCase();
          const proficiency: 'BASIC' | 'CONVERSATIONAL' | 'FLUENT' | 'NATIVE' =
            p === 'NATIVE' || p === 'FLUENT' || p === 'CONVERSATIONAL' ? p : 'BASIC';
          return { language: String(l.language).trim(), proficiency };
        })
    : [{ language: 'English', proficiency: 'BASIC' as const }];

  return {
    referenceCode: parsed.referenceCode || undefined,
    fullName: parsed.fullName || 'Unnamed Applicant',
    age: typeof parsed.age === 'number' ? parsed.age : undefined,
    gender: normalizedGender,
    nationality: parsed.nationality || 'Ethiopia',
    religion: parsed.religion || undefined,
    dateOfBirth: parsed.dateOfBirth || undefined,
    placeOfBirth: parsed.placeOfBirth || undefined,
    address: parsed.address || undefined,
    maritalStatus: parsed.maritalStatus || undefined,
    childrenCount: typeof parsed.childrenCount === 'number' ? parsed.childrenCount : undefined,
    heightCm: typeof parsed.heightCm === 'number' ? parsed.heightCm : undefined,
    weightKg: typeof parsed.weightKg === 'number' ? parsed.weightKg : undefined,
    phone: parsed.phone || undefined,
    email: parsed.email || undefined,
    jobCategory: parsed.jobCategory || 'Live-In Housemaid',
    jobTitle: parsed.jobTitle || 'House Maid',
    experienceYears: typeof parsed.experienceYears === 'number' ? parsed.experienceYears : 0,
    educationLevel: parsed.educationLevel || 'Primary',
    contractPeriod: parsed.contractPeriod || undefined,
    monthlySalary: parsed.monthlySalary || 'Negotiable',
    passportNumber: parsed.passportNumber || undefined,
    passportIssueDate: parsed.passportIssueDate || undefined,
    passportPlaceOfIssue: parsed.passportPlaceOfIssue || undefined,
    passportExpiryDate: parsed.passportExpiryDate || undefined,
    skills: Array.isArray(parsed.skills) ? parsed.skills.filter(Boolean) : ['Cleaning'],
    languages: normalizedLanguages,
    preferredCountries:
      Array.isArray(parsed.preferredCountries) && parsed.preferredCountries.length > 0
        ? parsed.preferredCountries.filter(Boolean)
        : ['Saudi Arabia', 'UAE'],
    bio:
      parsed.bio ||
      `${parsed.nationality || 'International'} domestic worker applicant ready for household placement.`,
    ...(extractedPhoto ?? {}),
  };
}

const DATE_TOKEN_REGEX =
  /\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/;

async function extractTravelDocumentFromPdfText(
  pdfBuffer: Buffer,
  documentType: DocumentType,
): Promise<ParsedTravelDocumentData | null> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(pdfBuffer),
      useSystemFonts: true,
      disableFontFace: true,
    });
    const doc = await loadingTask.promise;

    interface PdfItem {
      x: number;
      y: number;
      text: string;
    }

    const allItems: PdfItem[] = [];
    const plainLines: string[] = [];

    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const rowBuckets = new Map<number, Array<{ x: number; text: string }>>();

      for (const rawItem of content.items as Array<{ str?: string; transform?: number[] }>) {
        const str = (rawItem.str || '').trim();
        if (!str || !Array.isArray(rawItem.transform)) continue;
        const x = Math.round(rawItem.transform[4]);
        const y = Math.round(rawItem.transform[5] / 4) * 4 + (doc.numPages - p) * 2000;
        allItems.push({ x, y, text: str });
        if (!rowBuckets.has(y)) rowBuckets.set(y, []);
        rowBuckets.get(y)!.push({ x, text: str });
      }

      const sortedYs = Array.from(rowBuckets.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const rowText = rowBuckets
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((w) => w.text)
          .join(' ');
        if (rowText.trim()) plainLines.push(rowText.trim());
      }
    }

    const fullText = plainLines.join('\n');
    if (allItems.length === 0 || fullText.trim().length < 10) {
      return null;
    }

    const isAsciiToken = (t: string) =>
      /[A-Za-z0-9]/.test(t) && !/[\u0600-\u06FF\uE000-\uF8FF]/.test(t);

    const findRowValue = (labelRegex: RegExp): string | undefined => {
      const labelItem = allItems.find((w) => labelRegex.test(w.text));
      if (!labelItem) return undefined;
      const sameRow = allItems
        .filter(
          (w) =>
            w !== labelItem &&
            Math.abs(w.y - labelItem.y) <= 10 &&
            isAsciiToken(w.text) &&
            !labelRegex.test(w.text),
        )
        .sort((a, b) => a.x - b.x)
        .map((w) => w.text.replace(/^[-–—]\s*/, '').trim())
        .filter(Boolean);
      if (sameRow.length > 0) return sameRow.join(' ').trim();
      return undefined;
    };

    const rawExpiryVal =
      findRowValue(/^(?:Valid\s*(?:Until|Till|Thru)|Date\s*of\s*Expiry|Expiry\s*Date|Expiration\s*Date)$/i) ||
      (() => {
        for (const line of plainLines) {
          if (/(?:Valid\s*(?:Until|Till|Thru)|Date\s*of\s*Expiry|Expiry\s*Date|Expiration\s*Date)/i.test(line)) {
            const m = DATE_TOKEN_REGEX.exec(line);
            if (m) return m[1];
          }
        }
        return undefined;
      })();

    const rawIssueVal =
      findRowValue(/^(?:Valid\s*From|Date\s*of\s*Issue|Issue\s*Date)$/i) ||
      (() => {
        for (const line of plainLines) {
          if (/(?:Valid\s*From|Date\s*of\s*Issue|Issue\s*Date)/i.test(line)) {
            const m = DATE_TOKEN_REGEX.exec(line);
            if (m) return m[1];
          }
        }
        return undefined;
      })();

    const expiryMatch = rawExpiryVal ? DATE_TOKEN_REGEX.exec(rawExpiryVal) : null;
    let expiryDate = normalizeCvDateToIso(expiryMatch?.[1] || rawExpiryVal);
    const issueMatch = rawIssueVal ? DATE_TOKEN_REGEX.exec(rawIssueVal) : null;
    const issueDate = normalizeCvDateToIso(issueMatch?.[1] || rawIssueVal);

    const visaNumber = findRowValue(/^Visa\s*No\.?$/i);
    let passportNumber = findRowValue(/^Passport\s*No\.?$/i);
    let holderName = findRowValue(/^(?:Name|Full\s*Name)$/i);
    const nationality = findRowValue(/^Nationality$/i);
    const issuingAuthority = findRowValue(/^(?:Place\s*of\s*issue|Issuing\s*Authority)$/i);
    const durationRaw = findRowValue(/^Duration\s*of\s*Stay$/i);
    const durationMatch = durationRaw ? /(\d+\s*Days?)/i.exec(durationRaw) : null;

    // Passport MRZ fallback (e.g. P<ETH... / E000814632ETH0302232F3012257<<<<<<<<<<08)
    const mrzLine2Match = /([A-Z0-9<]{9})\d([A-Z]{3})(\d{6})\d([MF<])(\d{6})\d/i.exec(
      fullText.replace(/\s+/g, '\n'),
    );
    if (mrzLine2Match) {
      if (!passportNumber) {
        passportNumber = mrzLine2Match[1].replace(/</g, '').trim();
      }
      if (!expiryDate && documentType === 'PASSPORT') {
        expiryDate = parseMrzDateToIso(mrzLine2Match[5], 2000);
      }
    }

    if (!expiryDate && !passportNumber && !visaNumber) {
      return null;
    }

    return {
      documentType,
      expiryDate,
      issueDate,
      documentNumber: visaNumber || passportNumber,
      passportNumber,
      holderName: holderName || undefined,
      nationality: nationality || undefined,
      issuingAuthority: issuingAuthority || undefined,
      durationOfStay: durationMatch?.[1] || durationRaw || undefined,
      rawExpiryText: rawExpiryVal || expiryDate,
    };
  } catch {
    return null;
  }
}

async function extractTravelDocumentMetadata(params: {
  documentType: DocumentType;
  fileName: string;
  mimeType: string;
  dataBase64: string;
}): Promise<ParsedTravelDocumentData> {
  if (params.mimeType === 'application/pdf') {
    const pdfParsed = await extractTravelDocumentFromPdfText(
      Buffer.from(params.dataBase64, 'base64'),
      params.documentType,
    );
    if (pdfParsed?.expiryDate) {
      return pdfParsed;
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to read expiry dates from scanned images.',
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'GEMINI_API_KEY_MISSING';
    throw err;
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `You are a travel document verification extractor for Gesgar Foreign Employment Agency.
Analyze the uploaded ${params.documentType} document (${params.fileName}) and extract its dates and identifiers accurately.
Rules:
1. expiryDate MUST be converted to ISO YYYY-MM-DD format.
   - For VISA documents, read "Valid Until", "Expiry Date", "Valid Thru", or "Date of Expiry" (for example, KSA visas print dates as DD/MM/YYYY such as "03/01/2027" meaning 2027-01-03 — you can verify against Valid From + Duration of Stay, e.g. 05/10/2026 + 90 Days = 2027-01-03). Do NOT confuse the visa expiry with the passport MRZ expiry at the bottom of a visa printout.
   - For PASSPORT documents, read "Date of Expiry" / "Expiry Date" (e.g. "25.12.2030" -> "2030-12-25") and cross-check with MRZ line 2 YYMMDD (e.g. 301225 -> 2030-12-25).
   - For MEDICAL_CLEARANCE documents, read the certificate expiry / valid until date.
2. issueDate MUST also be converted to ISO YYYY-MM-DD format (e.g. Valid From or Date of Issue).
3. Put the exact printed expiry string in rawExpiryText (e.g. "03/01/2027" or "25.12.2030").
4. Extract documentNumber (Visa No. for visas, or Passport No. for passports), passportNumber, holderName, nationality, issuingAuthority, and durationOfStay if visible. Leave absent fields null or omitted.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.dataBase64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          expiryDate: { type: Type.STRING },
          issueDate: { type: Type.STRING },
          documentNumber: { type: Type.STRING },
          passportNumber: { type: Type.STRING },
          holderName: { type: Type.STRING },
          nationality: { type: Type.STRING },
          issuingAuthority: { type: Type.STRING },
          durationOfStay: { type: Type.STRING },
          rawExpiryText: { type: Type.STRING },
        },
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as Partial<ParsedTravelDocumentData>;

  const normalizedExpiry =
    normalizeCvDateToIso(parsed.expiryDate) ||
    normalizeCvDateToIso(parsed.rawExpiryText) ||
    (parsed.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.expiryDate.trim())
      ? parsed.expiryDate.trim()
      : undefined);

  const normalizedIssue =
    normalizeCvDateToIso(parsed.issueDate) ||
    (parsed.issueDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.issueDate.trim())
      ? parsed.issueDate.trim()
      : undefined);

  return {
    documentType: params.documentType,
    expiryDate: normalizedExpiry,
    issueDate: normalizedIssue,
    documentNumber: parsed.documentNumber?.trim() || undefined,
    passportNumber: parsed.passportNumber?.trim() || undefined,
    holderName: parsed.holderName?.trim() || undefined,
    nationality: parsed.nationality?.trim() || undefined,
    issuingAuthority: parsed.issuingAuthority?.trim() || undefined,
    durationOfStay: parsed.durationOfStay?.trim() || undefined,
    rawExpiryText: parsed.rawExpiryText?.trim() || normalizedExpiry,
  };
}

function syncApplicantExpiryFromDocument(params: {
  applicant: Applicant;
  documentType: DocumentType;
  fileName: string;
  expiryDate?: string | null;
  passportNumber?: string;
  actorUserId?: string;
}) {
  const { applicant, documentType, fileName, expiryDate, passportNumber, actorUserId } = params;
  if (documentType === 'PASSPORT') {
    if (expiryDate) applicant.passportExpiryDate = expiryDate.slice(0, 10);
    if (passportNumber) applicant.passportNumber = passportNumber;
  } else if (documentType === 'VISA' && expiryDate) {
    applicant.visaExpiryDate = expiryDate.slice(0, 10);
  }

  if (expiryDate && (documentType === 'PASSPORT' || documentType === 'VISA')) {
    const msDiff = new Date(expiryDate.slice(0, 10)).getTime() - Date.now();
    const daysRemaining = Math.ceil(msDiff / (1000 * 60 * 60 * 24));
    if (Number.isFinite(daysRemaining) && daysRemaining <= 60) {
      const docLabel = documentType === 'VISA' ? 'Visa' : 'Passport';
      pushNotification({
        type: 'EXPIRY_ALERT',
        title: `${docLabel} ${daysRemaining < 0 ? 'Expired' : 'Expiring Soon'}`,
        message: `${applicant.fullName}'s ${docLabel.toLowerCase()} (${fileName}) ${
          daysRemaining < 0
            ? `expired ${Math.abs(daysRemaining)} days ago`
            : `expires in ${daysRemaining} days (${expiryDate.slice(0, 10)})`
        }.`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: applicant.id,
        linkTo: `/agency/applicants/${applicant.id}`,
        actorUserId,
      });
    }
  }
}

// ============================================================================
// Seed Store (Spring Boot Domain Simulation)
// ============================================================================
const demoPass = hashPassword('Password123!');

const USERS: StoredUser[] = [
  {
    id: 'usr-admin-1',
    email: 'admin@meridianmobility.org',
    fullName: 'Claire Vance',
    role: 'ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-01-12T08:30:00.000Z',
    lastLoginAt: '2026-11-30T14:15:00.000Z',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-staff-1',
    email: 'staff@meridianmobility.org',
    fullName: 'Daniel Okafor',
    role: 'STAFF',
    status: 'ACTIVE',
    createdAt: '2026-02-04T10:00:00.000Z',
    lastLoginAt: '2026-11-29T16:40:00.000Z',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-partner-alzahra',
    email: 'recruit@alzahradomestic.ae',
    fullName: 'Layla Al-Mansoor',
    role: 'PARTNER_AGENCY',
    agencyId: 'ag-alzahra',
    agencyName: 'Al-Zahra Domestic Staffing LLC',
    status: 'ACTIVE',
    createdAt: '2026-03-18T09:15:00.000Z',
    lastLoginAt: '2026-11-30T11:20:00.000Z',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-partner-eurohome',
    email: 'talent@eurohomestaffing.com',
    fullName: 'Mei-Ling Tan',
    role: 'PARTNER_AGENCY',
    agencyId: 'ag-eurohome',
    agencyName: 'EuroHome & Asia Household Placement',
    status: 'ACTIVE',
    createdAt: '2026-04-22T07:50:00.000Z',
    lastLoginAt: '2026-11-28T09:05:00.000Z',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
];

const AGENCIES: PartnerAgency[] = [
  {
    id: 'ag-alzahra',
    name: 'Al-Zahra Domestic Staffing LLC',
    registrationNumber: 'AE-MOHRE-77412',
    country: 'UAE',
    contactPerson: 'Layla Al-Mansoor',
    contactEmail: 'recruit@alzahradomestic.ae',
    contactPhone: '+971 4 552 8910',
    allowedCountries: ['UAE', 'Saudi Arabia', 'Qatar', 'Kuwait'],
    allowedCategories: [
      'Live-In Housemaid',
      'General Housekeeping',
      'Housekeeper & Childcare',
      'Housekeeper & Elderly Care',
      'Villa & Estate Housekeeping',
    ],
    activeHoldsCount: 1,
    confirmedPicksCount: 1,
    deployedCount: 48,
    status: 'ACTIVE',
    registeredAt: '2026-03-18T09:15:00.000Z',
    quotas: [
      {
        id: 'qt-101',
        agencyId: 'ag-alzahra',
        jobCategory: 'Live-In Housemaid',
        targetCountry: 'UAE',
        openQuota: 35,
        filledCount: 24,
        salaryBand: '2,000 - 2,900 AED',
        deadlineDate: '2027-02-28',
      },
      {
        id: 'qt-102',
        agencyId: 'ag-alzahra',
        jobCategory: 'Housekeeper & Childcare',
        targetCountry: 'Saudi Arabia',
        openQuota: 20,
        filledCount: 11,
        salaryBand: '1,500 - 2,200 SAR',
        deadlineDate: '2027-03-15',
      },
    ],
  },
  {
    id: 'ag-eurohome',
    name: 'EuroHome & Asia Household Placement',
    registrationNumber: 'SG-MOM-49201',
    country: 'Singapore',
    contactPerson: 'Mei-Ling Tan',
    contactEmail: 'talent@eurohomestaffing.com',
    contactPhone: '+65 6412 3390',
    allowedCountries: ['Singapore', 'Cyprus', 'UAE'],
    allowedCategories: [
      'Live-In Housemaid',
      'General Housekeeping',
      'Housekeeper & Elderly Care',
      'Villa & Estate Housekeeping',
    ],
    activeHoldsCount: 0,
    confirmedPicksCount: 0,
    deployedCount: 31,
    status: 'ACTIVE',
    registeredAt: '2026-04-22T07:50:00.000Z',
    quotas: [
      {
        id: 'qt-201',
        agencyId: 'ag-eurohome',
        jobCategory: 'Housekeeper & Elderly Care',
        targetCountry: 'Singapore',
        openQuota: 25,
        filledCount: 17,
        salaryBand: '850 - 1,250 SGD',
        deadlineDate: '2027-01-31',
      },
    ],
  },
  {
    id: 'ag-alnoor',
    name: 'Al-Noor Domestic Recruitment WLL',
    registrationNumber: 'QA-MOL-11840',
    country: 'Qatar',
    contactPerson: 'Tariq Al-Kuwari',
    contactEmail: 'compliance@alnoordomestic.qa',
    contactPhone: '+974 4419 7200',
    allowedCountries: ['Qatar', 'Kuwait'],
    allowedCategories: ['Live-In Housemaid', 'General Housekeeping'],
    activeHoldsCount: 0,
    confirmedPicksCount: 0,
    deployedCount: 0,
    status: 'PENDING_APPROVAL',
    registeredAt: '2026-11-28T13:10:00.000Z',
    quotas: [],
  },
];

interface InternalDocumentRecord extends ApplicantDocument {
  storageKind: 'SEED_IMAGE' | 'SEED_VIDEO' | 'GENERATED_CV' | 'UPLOADED_FILE';
  storageRef: string;
}

const DOCUMENTS: InternalDocumentRecord[] = [
  // Marisol Reyes (app-1) — Live-In Housemaid
  {
    id: 'doc-1-photo',
    applicantId: 'app-1',
    documentType: 'PROFILE_PHOTO',
    fileName: 'marisol_reyes_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 245120,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-10T09:15:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_housemaid_1_1796115160950.jpg',
  },
  {
    id: 'doc-1-video',
    applicantId: 'app-1',
    documentType: 'INTRO_VIDEO',
    fileName: 'marisol_reyes_housekeeping_intro.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1843200,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-10T09:20:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_housemaid_1.mp4',
  },
  {
    id: 'doc-1-cv',
    applicantId: 'app-1',
    documentType: 'CV',
    fileName: 'Marisol_Reyes_Housemaid_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 14200,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-10T09:10:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-1',
  },
  {
    id: 'doc-1-passport',
    applicantId: 'app-1',
    documentType: 'PASSPORT',
    fileName: 'marisol_passport_biopage.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 312000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: false,
    expiryDate: daysFromNowIso(620),
    uploadedAt: '2026-11-10T09:12:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:02:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_housemaid_1_1796115160950.jpg',
  },
  {
    id: 'doc-1-med',
    applicantId: 'app-1',
    documentType: 'MEDICAL_CLEARANCE',
    fileName: 'gamca_medical_fit_reyes.html',
    mimeType: 'text/html',
    fileSizeBytes: 9800,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    expiryDate: daysFromNowIso(150),
    uploadedAt: '2026-11-11T14:00:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-11T16:15:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-1',
  },

  // Grace Mensah (app-2) — General Housekeeping & Laundry Specialist
  {
    id: 'doc-2-photo',
    applicantId: 'app-2',
    documentType: 'PROFILE_PHOTO',
    fileName: 'grace_mensah_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 221000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:30:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_housekeeper_2_1796115161114.jpg',
  },
  {
    id: 'doc-2-video',
    applicantId: 'app-2',
    documentType: 'INTRO_VIDEO',
    fileName: 'grace_mensah_laundry_housekeeping.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1740000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:35:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-12T10:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_housekeeper_2.mp4',
  },
  {
    id: 'doc-2-cv',
    applicantId: 'app-2',
    documentType: 'CV',
    fileName: 'Grace_Mensah_Housekeeper_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 15800,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:25:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-2',
  },
  {
    id: 'doc-2-passport',
    applicantId: 'app-2',
    documentType: 'PASSPORT',
    fileName: 'grace_passport.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 280000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    expiryDate: daysFromNowIso(480),
    uploadedAt: '2026-11-12T08:28:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_housekeeper_2_1796115161114.jpg',
  },

  // Naomi Osei (app-3) — Housekeeper & Childcare Helper (Passport expiring in 42 days -> Amber alert!)
  {
    id: 'doc-3-photo',
    applicantId: 'app-3',
    documentType: 'PROFILE_PHOTO',
    fileName: 'naomi_osei_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 254000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-14T10:15:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_nanny_3_1796115161743.jpg',
  },
  {
    id: 'doc-3-video',
    applicantId: 'app-3',
    documentType: 'INTRO_VIDEO',
    fileName: 'naomi_osei_childcare_kitchen_intro.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1920000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-14T10:20:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_nanny_3.mp4',
  },
  {
    id: 'doc-3-cv',
    applicantId: 'app-3',
    documentType: 'CV',
    fileName: 'Naomi_Osei_Housemaid_Nanny_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 13900,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-14T10:10:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-3',
  },
  {
    id: 'doc-3-passport',
    applicantId: 'app-3',
    documentType: 'PASSPORT',
    fileName: 'naomi_passport_expiring.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 298000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: false,
    expiryDate: daysFromNowIso(42),
    uploadedAt: '2026-11-14T10:12:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:02:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_nanny_3_1796115161743.jpg',
  },

  // Anjali Perera (app-4) — Currently HELD by Al-Zahra Domestic Staffing
  {
    id: 'doc-4-photo',
    applicantId: 'app-4',
    documentType: 'PROFILE_PHOTO',
    fileName: 'anjali_perera_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 230000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-15T09:00:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-15T11:30:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_elderly_4_1796115162610.jpg',
  },
  {
    id: 'doc-4-video',
    applicantId: 'app-4',
    documentType: 'INTRO_VIDEO',
    fileName: 'anjali_perera_elderly_housekeeping.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1680000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-15T09:10:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-15T11:35:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_elderly_4.mp4',
  },
  {
    id: 'doc-4-cv',
    applicantId: 'app-4',
    documentType: 'CV',
    fileName: 'Anjali_Perera_Senior_Housekeeper_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 12800,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-15T09:05:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-15T11:30:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-4',
  },

  // David Kamau (app-5) — Villa & Estate Housekeeper, Passport expired 12 days ago (Red alert!)
  {
    id: 'doc-5-photo',
    applicantId: 'app-5',
    documentType: 'PROFILE_PHOTO',
    fileName: 'david_kamau_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 261000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:00:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-16T13:15:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_villa_5_1796115162273.jpg',
  },
  {
    id: 'doc-5-video',
    applicantId: 'app-5',
    documentType: 'INTRO_VIDEO',
    fileName: 'david_kamau_villa_steward_intro.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1790000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:05:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-16T13:20:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_villa_5.mp4',
  },
  {
    id: 'doc-5-cv',
    applicantId: 'app-5',
    documentType: 'CV',
    fileName: 'David_Kamau_Villa_Housekeeper_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 11900,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:02:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-16T13:15:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-5',
  },
  {
    id: 'doc-5-passport',
    applicantId: 'app-5',
    documentType: 'PASSPORT',
    fileName: 'david_passport_scan.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 245000,
    verificationStatus: 'REJECTED',
    rejectionReason: 'Passport expired 12 days ago. Awaiting renewed booklet scan.',
    approvedForPartnerView: false,
    expiryDate: daysFromNowIso(-12),
    uploadedAt: '2026-11-16T11:08:00Z',
    uploadedBy: 'Claire Vance',
    uploadedByUserId: 'usr-admin-1',
    verifiedAt: '2026-11-16T13:22:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_villa_5_1796115162273.jpg',
  },

  // Siti Rahayu (app-6) — PICKED by Al-Zahra Domestic Staffing
  {
    id: 'doc-6-cv',
    applicantId: 'app-6',
    documentType: 'CV',
    fileName: 'Siti_Rahayu_Housemaid_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 12100,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-05T09:00:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-05T10:30:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-6',
  },
];

const AUDIT_EVENTS: AuditEvent[] = [
  {
    id: 'evt-1',
    applicantId: 'app-4',
    timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    actorName: 'Layla Al-Mansoor (Al-Zahra Domestic Staffing LLC)',
    actorRole: 'PARTNER_AGENCY',
    action: 'Exclusive 24h Hold Placed',
    details: 'Candidate reserved exclusively for Dubai family residence & elder-care placement review.',
    stageFrom: 'READY_FOR_PARTNER',
    stageTo: 'HELD',
  },
  {
    id: 'evt-2',
    applicantId: 'app-6',
    timestamp: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    actorName: 'Layla Al-Mansoor (Al-Zahra Domestic Staffing LLC)',
    actorRole: 'PARTNER_AGENCY',
    action: 'Selection Confirmed',
    details: 'Partner confirmed live-in housemaid selection and requested domestic worker visa packet.',
    stageFrom: 'HELD',
    stageTo: 'PICKED',
  },
  {
    id: 'evt-3',
    applicantId: 'app-1',
    timestamp: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    actorName: 'Claire Vance',
    actorRole: 'ADMIN',
    action: 'Documents Verified & Published',
    details: 'CV, Intro Video, and GAMCA Medical Clearance verified and approved for partner view.',
    stageFrom: 'DOCS_PENDING',
    stageTo: 'READY_FOR_PARTNER',
  },
  {
    id: 'evt-4',
    applicantId: 'app-5',
    timestamp: new Date(Date.now() - 32 * 60 * 60 * 1000).toISOString(),
    actorName: 'Claire Vance',
    actorRole: 'ADMIN',
    action: 'Document Rejected',
    details: 'Passport scan rejected due to expiration. Renewal requested from applicant.',
  },
];

const APPLICANTS: Applicant[] = [
  {
    id: 'app-1',
    referenceCode: 'HM-2026-0412',
    fullName: 'Marisol Reyes',
    age: 29,
    gender: 'FEMALE',
    nationality: 'Philippines',
    email: 'marisol.reyes@example.org',
    phone: '+63 917 412 8891',
    jobCategory: 'Live-In Housemaid',
    jobTitle: 'Experienced Live-In Housemaid & Family Cook',
    experienceYears: 6,
    educationLevel: 'Secondary Certificate',
    skills: ['Deep Cleaning', 'Laundry & Steam Ironing', 'Arabic & Asian Cooking', 'Kitchen Hygiene', 'Wardrobe Care'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
      { language: 'Tagalog', proficiency: 'NATIVE' },
      { language: 'Arabic', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['UAE', 'Qatar', 'Singapore'],
    monthlySalary: '2,400 AED',
    passportNumber: 'P9482019A',
    passportExpiryDate: daysFromNowIso(620),
    visaExpiryDate: null,
    bio: 'Six years serving private family households in Dubai and Singapore. Experienced in full daily residence housekeeping, fine garment steaming, hygienic kitchen prep, and independent household supply management.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-1-photo',
    videoDocumentId: 'doc-1-video',
    cvDocumentId: 'doc-1-cv',
    hasVideo: true,
    documentsVerifiedCount: 5,
    documentsTotalCount: 5,
    createdByUserId: 'usr-staff-1',
    createdByName: 'Daniel Okafor',
    cvUploadedByUserId: 'usr-staff-1',
    cvUploadedByName: 'Daniel Okafor',
    managedByUserId: 'usr-staff-1',
    managedByName: 'Daniel Okafor',
    createdAt: '2026-11-10T09:00:00Z',
    updatedAt: '2026-11-11T16:15:00Z',
  },
  {
    id: 'app-2',
    referenceCode: 'HM-2026-0415',
    fullName: 'Grace Mensah',
    age: 34,
    gender: 'FEMALE',
    nationality: 'Ghana',
    email: 'grace.mensah@example.org',
    phone: '+233 24 554 2201',
    jobCategory: 'General Housekeeping',
    jobTitle: 'Executive Housekeeper & Linen Care Specialist',
    experienceYears: 8,
    educationLevel: 'Hospitality & Housekeeping Diploma',
    skills: ['Hotel-Grade Bed Making', 'Delicate Fabric Laundry', 'Marble & Wood Surface Care', 'Sanitization', 'Closet Organization'],
    languages: [
      { language: 'English', proficiency: 'NATIVE' },
      { language: 'Arabic', proficiency: 'BASIC' },
    ],
    preferredCountries: ['UAE', 'Saudi Arabia', 'Cyprus'],
    monthlySalary: '2,800 AED',
    passportNumber: 'G7834120B',
    passportExpiryDate: daysFromNowIso(480),
    visaExpiryDate: null,
    bio: 'Eight years across luxury serviced apartments and multi-bedroom private residences. Trained in eco-safe stain removal, fine linen pressing, crystal/silverware maintenance, and weekly deep-cleaning schedules.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-2-photo',
    videoDocumentId: 'doc-2-video',
    cvDocumentId: 'doc-2-cv',
    hasVideo: true,
    documentsVerifiedCount: 4,
    documentsTotalCount: 4,
    createdByUserId: 'usr-admin-1',
    createdByName: 'Claire Vance',
    cvUploadedByUserId: 'usr-admin-1',
    cvUploadedByName: 'Claire Vance',
    managedByUserId: 'usr-admin-1',
    managedByName: 'Claire Vance',
    createdAt: '2026-11-12T08:00:00Z',
    updatedAt: '2026-11-12T10:05:00Z',
  },
  {
    id: 'app-3',
    referenceCode: 'HM-2026-0419',
    fullName: 'Naomi Osei',
    age: 27,
    gender: 'FEMALE',
    nationality: 'Kenya',
    email: 'naomi.osei@example.org',
    phone: '+254 712 619 334',
    jobCategory: 'Housekeeper & Childcare',
    jobTitle: 'Live-In Housekeeper & Toddler Care Helper',
    experienceYears: 4,
    educationLevel: 'Early Childhood & Domestic Care Certificate',
    skills: ['Daily Housekeeping', 'Toddler Meal Prep', 'Nursery Sanitization', 'School Routine Support', 'Laundry & Folding'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
    ],
    preferredCountries: ['UAE', 'Qatar', 'Singapore'],
    monthlySalary: '2,500 AED',
    passportNumber: 'KE0842194',
    passportExpiryDate: daysFromNowIso(42),
    visaExpiryDate: daysFromNowIso(25),
    bio: 'Four years combining full household cleaning and laundry duties with gentle, attentive care for toddlers and school-age children. Certified in pediatric first aid and hygienic bottle/kitchen sanitization.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-3-photo',
    videoDocumentId: 'doc-3-video',
    cvDocumentId: 'doc-3-cv',
    hasVideo: true,
    documentsVerifiedCount: 4,
    documentsTotalCount: 4,
    createdByUserId: 'usr-staff-1',
    createdByName: 'Daniel Okafor',
    cvUploadedByUserId: 'usr-staff-1',
    cvUploadedByName: 'Daniel Okafor',
    managedByUserId: 'usr-staff-1',
    managedByName: 'Daniel Okafor',
    createdAt: '2026-11-14T10:00:00Z',
    updatedAt: '2026-11-14T12:05:00Z',
  },
  {
    id: 'app-4',
    referenceCode: 'HM-2026-0421',
    fullName: 'Anjali Perera',
    age: 36,
    gender: 'FEMALE',
    nationality: 'Sri Lanka',
    email: 'anjali.perera@example.org',
    phone: '+94 77 889 1042',
    jobCategory: 'Housekeeper & Elderly Care',
    jobTitle: 'Senior Care Companion & Domestic Housekeeper',
    experienceYears: 9,
    educationLevel: 'Domestic Caregiving Certificate',
    skills: ['Elderly Companionship', 'Low-Sodium Meal Prep', 'Bedroom & Bath Sanitization', 'Medication Reminders', 'Gentle Housekeeping'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
      { language: 'Arabic', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['UAE', 'Singapore', 'Cyprus'],
    monthlySalary: '2,700 AED',
    passportNumber: 'SL5521098',
    passportExpiryDate: daysFromNowIso(540),
    visaExpiryDate: null,
    bio: 'Nine years supporting elderly family members with calm daily housekeeping, nutritious home cooking, mobility assistance, and spotless bedroom/laundry upkeep.',
    placementStatus: 'HELD',
    heldByAgencyId: 'ag-alzahra',
    heldByAgencyName: 'Al-Zahra Domestic Staffing LLC',
    holdExpiresAt: hoursFromNowIso(21.5),
    partnerPickStage: 'HELD',
    photoDocumentId: 'doc-4-photo',
    videoDocumentId: 'doc-4-video',
    cvDocumentId: 'doc-4-cv',
    hasVideo: true,
    documentsVerifiedCount: 3,
    documentsTotalCount: 3,
    createdByUserId: 'usr-staff-1',
    createdByName: 'Daniel Okafor',
    cvUploadedByUserId: 'usr-staff-1',
    cvUploadedByName: 'Daniel Okafor',
    managedByUserId: 'usr-staff-1',
    managedByName: 'Daniel Okafor',
    createdAt: '2026-11-15T09:00:00Z',
    updatedAt: '2026-11-29T18:00:00Z',
  },
  {
    id: 'app-5',
    referenceCode: 'HM-2026-0426',
    fullName: 'David Kamau',
    age: 33,
    gender: 'MALE',
    nationality: 'Kenya',
    email: 'david.kamau@example.org',
    phone: '+254 722 442 710',
    jobCategory: 'Villa & Estate Housekeeping',
    jobTitle: 'Private Villa Housekeeper & Estate Steward',
    experienceYears: 7,
    educationLevel: 'Hospitality Certificate',
    skills: ['Large Villa Deep Cleaning', 'Glass & Marble Polishing', 'Table Service', 'Poolside Patio Upkeep', 'Inventory & Errands'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
      { language: 'Arabic', proficiency: 'BASIC' },
    ],
    preferredCountries: ['UAE', 'Saudi Arabia', 'Qatar'],
    monthlySalary: '3,000 AED',
    passportNumber: 'KE7741290',
    passportExpiryDate: daysFromNowIso(-12),
    visaExpiryDate: null,
    bio: 'Seven years managing interior cleaning, floor care, guest reception, and outdoor courtyard upkeep for multi-villa private compounds.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-5-photo',
    videoDocumentId: 'doc-5-video',
    cvDocumentId: 'doc-5-cv',
    hasVideo: true,
    documentsVerifiedCount: 3,
    documentsTotalCount: 4,
    createdByUserId: 'usr-admin-1',
    createdByName: 'Claire Vance',
    cvUploadedByUserId: 'usr-admin-1',
    cvUploadedByName: 'Claire Vance',
    managedByUserId: 'usr-admin-1',
    managedByName: 'Claire Vance',
    createdAt: '2026-11-16T11:00:00Z',
    updatedAt: '2026-11-16T13:22:00Z',
  },
  {
    id: 'app-6',
    referenceCode: 'HM-2026-0430',
    fullName: 'Siti Rahayu',
    age: 31,
    gender: 'FEMALE',
    nationality: 'Indonesia',
    email: 'siti.rahayu@example.org',
    phone: '+62 812 512 9044',
    jobCategory: 'Live-In Housemaid',
    jobTitle: 'All-Around Live-In Housemaid & Cook',
    experienceYears: 5,
    educationLevel: 'Secondary Certificate',
    skills: ['Daily Home Cleaning', 'Halal Meal Cooking', 'Ironing & Laundry', 'Pet-Friendly Home Care'],
    languages: [
      { language: 'Arabic', proficiency: 'CONVERSATIONAL' },
      { language: 'English', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['Saudi Arabia', 'UAE', 'Kuwait'],
    monthlySalary: '2,200 SAR',
    passportNumber: 'ID4490123',
    passportExpiryDate: daysFromNowIso(18),
    visaExpiryDate: null,
    bio: 'Five years working with Gulf households in Riyadh and Abu Dhabi. Skilled in daily apartment and villa upkeep, halal family meal preparation, and respectful household privacy.',
    placementStatus: 'PICKED',
    pickedByAgencyId: 'ag-alzahra',
    pickedByAgencyName: 'Al-Zahra Domestic Staffing LLC',
    partnerPickStage: 'PICKED',
    photoDocumentId: null,
    videoDocumentId: null,
    cvDocumentId: 'doc-6-cv',
    hasVideo: false,
    documentsVerifiedCount: 1,
    documentsTotalCount: 1,
    createdByUserId: 'usr-staff-1',
    createdByName: 'Daniel Okafor',
    cvUploadedByUserId: 'usr-staff-1',
    cvUploadedByName: 'Daniel Okafor',
    managedByUserId: 'usr-staff-1',
    managedByName: 'Daniel Okafor',
    createdAt: '2026-11-05T09:00:00Z',
    updatedAt: '2026-11-28T14:30:00Z',
  },
];

const PARTNER_PICKS: PartnerPickRecord[] = [
  {
    pickId: 'pick-101',
    applicant: APPLICANTS[3], // Anjali Perera (HELD)
    stage: 'HELD',
    pickedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    holdExpiresAt: APPLICANTS[3].holdExpiresAt,
    notes: 'Shortlisted for Dubai Jumeirah family villa elder-care & housekeeping',
  },
  {
    pickId: 'pick-102',
    applicant: APPLICANTS[5], // Siti Rahayu (PICKED)
    stage: 'PICKED',
    pickedAt: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    notes: 'Confirmed for Riyadh family household contract',
  },
];

interface InternalNotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  targetRoles: UserRole[];
  targetAgencyId?: string;
  applicantId?: string | null;
  linkTo?: string | null;
  createdAt: string;
  readByUserIds: string[];
}

const NOTIFICATIONS: InternalNotificationRecord[] = [
  {
    id: 'notif-1',
    type: 'PARTNER_HOLD',
    title: '24h Exclusive Hold Placed',
    message: 'Al-Zahra Domestic Staffing LLC placed a 24h hold on Anjali Perera (HM-2026-0421).',
    targetRoles: ['ADMIN', 'STAFF', 'PARTNER_AGENCY'],
    targetAgencyId: 'ag-alzahra',
    applicantId: 'app-4',
    linkTo: '/agency/applicants/app-4',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    readByUserIds: [],
  },
  {
    id: 'notif-2',
    type: 'EXPIRY_ALERT',
    title: 'Passport Expired — Action Required',
    message: 'David Kamau (HM-2026-0426) passport expired 12 days ago and requires renewal upload.',
    targetRoles: ['ADMIN', 'STAFF'],
    applicantId: 'app-5',
    linkTo: '/agency/applicants/app-5',
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
    readByUserIds: [],
  },
  {
    id: 'notif-3',
    type: 'PARTNER_PICK',
    title: 'Selection Confirmed',
    message: 'Al-Zahra Domestic Staffing LLC confirmed placement selection for Siti Rahayu (HM-2026-0430).',
    targetRoles: ['ADMIN', 'STAFF', 'PARTNER_AGENCY'],
    targetAgencyId: 'ag-alzahra',
    applicantId: 'app-6',
    linkTo: '/agency/applicants/app-6',
    createdAt: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    readByUserIds: ['usr-admin-1'],
  },
  {
    id: 'notif-4',
    type: 'PARTNER_REGISTERED',
    title: 'Partner Registration Pending Review',
    message: 'Al-Noor Domestic Recruitment WLL (QA-MOL-11840) is awaiting compliance approval.',
    targetRoles: ['ADMIN', 'STAFF'],
    linkTo: '/agency/partners',
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    readByUserIds: [],
  },
  {
    id: 'notif-5',
    type: 'STATUS_CHANGED',
    title: 'New Verified Candidates Available',
    message: 'Marisol Reyes, Grace Mensah, and Naomi Osei are verified and ready in the Partner Pool.',
    targetRoles: ['PARTNER_AGENCY'],
    linkTo: '/partner/candidates',
    createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    readByUserIds: [],
  },
];

function pushNotification(input: {
  type: NotificationType;
  title: string;
  message: string;
  targetRoles: UserRole[];
  targetAgencyId?: string;
  applicantId?: string | null;
  linkTo?: string | null;
  actorUserId?: string;
}) {
  NOTIFICATIONS.unshift({
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: input.type,
    title: input.title,
    message: input.message,
    targetRoles: input.targetRoles,
    targetAgencyId: input.targetAgencyId,
    applicantId: input.applicantId ?? null,
    linkTo: input.linkTo ?? null,
    createdAt: new Date().toISOString(),
    readByUserIds: input.actorUserId ? [input.actorUserId] : [],
  });
}

function getVisibleNotificationsForUser(user: {
  sub: string;
  role: UserRole;
  agencyId?: string;
}): InternalNotificationRecord[] {
  return NOTIFICATIONS.filter((n) => {
    if (!n.targetRoles.includes(user.role)) return false;
    if (user.role === 'PARTNER_AGENCY') {
      return !n.targetAgencyId || n.targetAgencyId === user.agencyId;
    }
    return true;
  });
}

function toPublicNotification(
  n: InternalNotificationRecord,
  user: { sub: string; role: UserRole },
): AppNotification {
  let linkTo = n.linkTo ?? null;
  if (user.role === 'PARTNER_AGENCY' && linkTo?.startsWith('/agency/applicants/')) {
    linkTo = '/partner/my-picks';
  }
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    applicantId: n.applicantId ?? null,
    linkTo,
    createdAt: n.createdAt,
    isRead: n.readByUserIds.includes(user.sub),
  };
}

// ============================================================================
// Helper Functions
// ============================================================================
function getApplicantSummaryWithCounts(app: Applicant): Applicant {
  const docs = DOCUMENTS.filter((d) => d.applicantId === app.id);
  const verifiedCount = docs.filter((d) => d.verificationStatus === 'VERIFIED').length;
  const assignedAgencyId = app.pickedByAgencyId || app.heldByAgencyId;
  return {
    ...app,
    assignedAgencyLogoUrl: getAgencyLogoUrl(assignedAgencyId) ?? null,
    documentsVerifiedCount: verifiedCount,
    documentsTotalCount: docs.length,
  };
}

function isDocExpiringWithin(dateStr: string | null | undefined, days: number): boolean {
  if (!dateStr) return false;
  const diffDays = Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  return diffDays <= days;
}

function buildGeneratedCvHtml(app: Applicant): string {
  const safe = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${safe(app.fullName)} — Curriculum Vitae</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 32px; line-height: 1.55; background: #ffffff; }
    .header { border-bottom: 2px solid #9f8e3e; padding-bottom: 16px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 22px; }
    .role { color: #6f6126; font-weight: 600; font-size: 14px; margin-top: 4px; }
    .meta { color: #475569; font-size: 12px; margin-top: 8px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-top: 22px; }
    ul { margin: 8px 0; padding-left: 18px; font-size: 13px; }
    p { font-size: 13px; color: #1e293b; }
  </style>
</head>
<body>
  <div class="header">
    <h1>${safe(app.fullName)}</h1>
    <div class="role">${safe(app.jobTitle)}</div>
    <div class="meta">Ref: ${safe(app.referenceCode)} · Nationality: ${safe(app.nationality)} · Experience: ${app.experienceYears} years · Education: ${safe(app.educationLevel)}</div>
  </div>
  <h2>Professional Summary</h2>
  <p>${safe(app.bio)}</p>
  <h2>Core Technical &amp; Trade Competencies</h2>
  <ul>${app.skills.map((s) => `<li>${safe(s)}</li>`).join('')}</ul>
  <h2>Languages</h2>
  <ul>${app.languages.map((l) => `<li>${safe(l.language)} — ${safe(l.proficiency)}</li>`).join('')}</ul>
  <h2>Target Deployment Preferences</h2>
  <p>Preferred Countries: ${safe(app.preferredCountries.join(', '))} · Monthly Salary: ${safe(app.monthlySalary)} / month</p>
</body>
</html>`;
}

// ============================================================================
// Express App & Auth Middlewares
// ============================================================================
interface AuthedRequest extends Request {
  authUser?: JwtPayload;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function verifyCsrfHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ status: 401, code: 'UNAUTHORIZED', message: 'Missing bearer token' });
    return;
  }
  const token = authHeader.slice(7);
  const payload = verifyJwt(token);
  if (!payload || payload.type !== 'access') {
    res.status(401).json({ status: 401, code: 'TOKEN_EXPIRED', message: 'Access token invalid or expired' });
    return;
  }
  const currentUser = USERS.find((u) => u.id === payload.sub);
  if (!currentUser || currentUser.status !== 'ACTIVE') {
    res.status(401).json({ status: 401, code: 'ACCOUNT_INACTIVE', message: 'User account is suspended or removed' });
    return;
  }
  if (currentUser.role === 'PARTNER_AGENCY' && currentUser.agencyId) {
    const linkedAgency = AGENCIES.find((a) => a.id === currentUser.agencyId);
    if (!linkedAgency || linkedAgency.status !== 'ACTIVE') {
      res.status(403).json({
        status: 403,
        code: 'AGENCY_INACTIVE',
        message: 'Partner agency access is suspended or awaiting approval.',
      });
      return;
    }
  }
  req.authUser = {
    ...payload,
    role: currentUser.role,
    fullName: currentUser.fullName,
    agencyId: currentUser.agencyId,
    agencyName: currentUser.agencyName,
  };
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      res.status(403).json({ status: 403, code: 'FORBIDDEN', message: 'Insufficient role permissions' });
      return;
    }
    next();
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body handler ONLY for presigned upload PUT route
  app.put(
    '/api/storage/upload/:uploadToken',
    express.raw({ type: '*/*', limit: '105mb' }),
    (req: Request, res: Response) => {
      const tokenPayload = verifyPresignedToken<{ storageKey: string; exp: number }>(
        req.params.uploadToken,
      );
      if (!tokenPayload) {
        res.status(403).json({ status: 403, code: 'PRESIGNED_EXPIRED', message: 'Upload URL expired' });
        return;
      }
      const safeName = path.basename(tokenPayload.storageKey);
      const destPath = path.resolve(UPLOAD_DIR, safeName);
      if (!destPath.startsWith(UPLOAD_DIR + path.sep)) {
        res.status(400).json({ status: 400, code: 'INVALID_KEY', message: 'Invalid storage key' });
        return;
      }
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      fs.writeFileSync(destPath, body);
      res.status(200).json({ uploaded: true, size: body.length });
    },
  );

  app.post(
    '/api/applicants/parse-cv',
    express.json({ limit: '25mb' }),
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as {
          fileName?: string;
          mimeType?: string;
          dataBase64?: string;
        };
        const fileName = String(body.fileName || 'cv.pdf').trim();
        const mimeType = String(body.mimeType || '').toLowerCase().trim();
        const dataBase64 = String(body.dataBase64 || '').trim();

        if (!ALLOWED_CV_MIME_TYPES.has(mimeType)) {
          res.status(400).json({
            status: 400,
            code: 'UNSUPPORTED_CV_FORMAT',
            message: 'Upload a PDF, JPG, PNG, or WebP CV file for automatic extraction.',
          });
          return;
        }
        if (!dataBase64 || dataBase64.length > 20 * 1024 * 1024) {
          res.status(400).json({
            status: 400,
            code: 'INVALID_CV_PAYLOAD',
            message: 'CV file payload is missing or exceeds the 15 MB limit.',
          });
          return;
        }

        const extracted = await extractApplicantFromCv({ fileName, mimeType, dataBase64 });
        res.json(extracted);
      } catch (err: unknown) {
        const e = err as Error & { status?: number; code?: string };
        const status = e.status || 500;
        res.status(status).json({
          status,
          code: e.code || 'CV_EXTRACTION_FAILED',
          message: e.message || 'Could not extract structured fields from CV.',
        });
      }
    },
  );

  app.post(
    '/api/documents/parse-expiry',
    express.json({ limit: '25mb' }),
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    async (req: AuthedRequest, res: Response) => {
      try {
        const body = req.body as {
          documentType?: DocumentType;
          fileName?: string;
          mimeType?: string;
          dataBase64?: string;
        };
        const documentType: DocumentType =
          body.documentType === 'PASSPORT' ||
          body.documentType === 'VISA' ||
          body.documentType === 'MEDICAL_CLEARANCE'
            ? body.documentType
            : 'VISA';
        const fileName = String(body.fileName || 'document.pdf').trim();
        const mimeType = String(body.mimeType || '').toLowerCase().trim();
        const dataBase64 = String(body.dataBase64 || '').trim();

        if (!ALLOWED_CV_MIME_TYPES.has(mimeType)) {
          res.status(400).json({
            status: 400,
            code: 'UNSUPPORTED_DOCUMENT_FORMAT',
            message: 'Upload a PDF, JPG, PNG, or WebP document to extract its expiry date.',
          });
          return;
        }
        if (!dataBase64 || dataBase64.length > 20 * 1024 * 1024) {
          res.status(400).json({
            status: 400,
            code: 'INVALID_DOCUMENT_PAYLOAD',
            message: 'Document payload is missing or exceeds the 15 MB limit.',
          });
          return;
        }

        const extracted = await extractTravelDocumentMetadata({
          documentType,
          fileName,
          mimeType,
          dataBase64,
        });
        res.json(extracted);
      } catch (err: unknown) {
        const e = err as Error & { status?: number; code?: string };
        const status = e.status || 500;
        res.status(status).json({
          status,
          code: e.code || 'DOCUMENT_EXPIRY_EXTRACTION_FAILED',
          message: e.message || 'Could not extract expiry date from uploaded document.',
        });
      }
    },
  );

  app.use(express.json({ limit: '5mb' }));

  // --- Auth Endpoints ---
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || !password) {
      res.status(400).json({ status: 400, code: 'BAD_REQUEST', message: 'Email and password required' });
      return;
    }

    const found = USERS.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!found || !verifyPassword(password, found.passwordSalt, found.passwordHash)) {
      res.status(401).json({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
      return;
    }

    if (found.status !== 'ACTIVE') {
      res.status(403).json({
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
        message: 'This user account is suspended. Contact a system administrator.',
      });
      return;
    }

    if (found.role === 'PARTNER_AGENCY' && found.agencyId) {
      const linkedAgency = AGENCIES.find((a) => a.id === found.agencyId);
      if (!linkedAgency || linkedAgency.status === 'SUSPENDED') {
        res.status(403).json({
          status: 403,
          code: 'AGENCY_SUSPENDED',
          message: 'Your partner agency access is currently suspended.',
        });
        return;
      }
      if (linkedAgency.status === 'PENDING_APPROVAL') {
        res.status(403).json({
          status: 403,
          code: 'AGENCY_PENDING',
          message: 'Your partner agency registration is awaiting compliance approval.',
        });
        return;
      }
    }

    found.lastLoginAt = new Date().toISOString();

    const baseClaims = {
      sub: found.id,
      email: found.email,
      fullName: found.fullName,
      role: found.role,
      agencyId: found.agencyId,
      agencyName: found.agencyName,
    };

    const accessToken = signJwt({ ...baseClaims, type: 'access' }, 900);
    const refreshToken = signJwt({ ...baseClaims, type: 'refresh' }, 7 * 24 * 3600);

    res.cookie('meridian_refresh', refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    res.json({
      accessToken,
      expiresInSeconds: 900,
      user: {
        id: found.id,
        email: found.email,
        fullName: found.fullName,
        role: found.role,
        agencyId: found.agencyId,
        agencyName: found.agencyName,
        agencyLogoUrl: getAgencyLogoUrl(found.agencyId),
      },
    });
  });

  app.post('/api/auth/refresh', (req: Request, res: Response) => {
    if (!verifyCsrfHeader(req)) {
      res.status(403).json({ status: 403, code: 'CSRF_BLOCKED', message: 'Invalid request origin' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const refreshToken = cookies.meridian_refresh;
    if (!refreshToken) {
      res.status(401).json({ status: 401, code: 'NO_REFRESH_TOKEN', message: 'Session not found' });
      return;
    }
    const payload = verifyJwt(refreshToken);
    if (!payload || payload.type !== 'refresh') {
      res.status(401).json({ status: 401, code: 'INVALID_REFRESH', message: 'Session expired' });
      return;
    }

    const activeUser = USERS.find((u) => u.id === payload.sub);
    if (!activeUser || activeUser.status !== 'ACTIVE') {
      res.status(401).json({ status: 401, code: 'ACCOUNT_INACTIVE', message: 'Session revoked' });
      return;
    }
    if (activeUser.role === 'PARTNER_AGENCY' && activeUser.agencyId) {
      const linkedAgency = AGENCIES.find((a) => a.id === activeUser.agencyId);
      if (!linkedAgency || linkedAgency.status !== 'ACTIVE') {
        res.status(403).json({ status: 403, code: 'AGENCY_INACTIVE', message: 'Partner agency inactive' });
        return;
      }
    }

    const accessToken = signJwt(
      {
        sub: activeUser.id,
        email: activeUser.email,
        fullName: activeUser.fullName,
        role: activeUser.role,
        agencyId: activeUser.agencyId,
        agencyName: activeUser.agencyName,
        type: 'access',
      },
      900,
    );

    res.json({
      accessToken,
      expiresInSeconds: 900,
      user: {
        id: activeUser.id,
        email: activeUser.email,
        fullName: activeUser.fullName,
        role: activeUser.role,
        agencyId: activeUser.agencyId,
        agencyName: activeUser.agencyName,
        agencyLogoUrl: getAgencyLogoUrl(activeUser.agencyId),
      },
    });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    const body = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
      agencyName?: string;
      registrationNumber?: string;
      country?: string;
      contactPhone?: string;
      logoUrl?: string;
      allowedCountries?: string[];
      allowedCategories?: string[];
    };

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const agencyName = String(body.agencyName || '').trim();
    const registrationNumber = String(body.registrationNumber || '').trim();
    const country = String(body.country || '').trim();
    const contactPhone = body.contactPhone ? String(body.contactPhone).trim() : undefined;
    const logoUrl = sanitizeAgencyLogoUrl(body.logoUrl);

    if (
      fullName.length < 2 ||
      !email.includes('@') ||
      password.length < 8 ||
      agencyName.length < 2 ||
      registrationNumber.length < 3 ||
      country.length < 2
    ) {
      res.status(400).json({
        status: 400,
        code: 'VALIDATION_ERROR',
        message: 'Valid contact name, email, 8+ char password, agency name, registration number, and country are required.',
      });
      return;
    }

    if (USERS.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({
        status: 409,
        code: 'EMAIL_EXISTS',
        message: 'An account with this work email already exists.',
      });
      return;
    }

    if (AGENCIES.some((a) => a.registrationNumber.toLowerCase() === registrationNumber.toLowerCase())) {
      res.status(409).json({
        status: 409,
        code: 'AGENCY_EXISTS',
        message: 'A partner agency with this registration number is already registered.',
      });
      return;
    }

    const allowedCountries =
      Array.isArray(body.allowedCountries) && body.allowedCountries.length > 0
        ? body.allowedCountries.map((c) => String(c).trim()).filter(Boolean)
        : [country];

    const allowedCategories =
      Array.isArray(body.allowedCategories) && body.allowedCategories.length > 0
        ? body.allowedCategories.map((c) => String(c).trim()).filter(Boolean)
        : ['Live-In Housemaid', 'General Housekeeping'];

    const nowIso = new Date().toISOString();
    const agencyId = `ag-${Date.now()}`;
    const newAgency: PartnerAgency = {
      id: agencyId,
      name: agencyName,
      registrationNumber,
      country,
      contactPerson: fullName,
      contactEmail: email,
      contactPhone,
      logoUrl,
      allowedCountries,
      allowedCategories,
      activeHoldsCount: 0,
      confirmedPicksCount: 0,
      deployedCount: 0,
      status: 'ACTIVE',
      registeredAt: nowIso,
      quotas: [],
    };
    AGENCIES.unshift(newAgency);

    const { salt, hash } = hashPassword(password);
    const newUser: StoredUser = {
      id: `usr-partner-${Date.now()}`,
      email,
      fullName,
      role: 'PARTNER_AGENCY',
      agencyId: newAgency.id,
      agencyName: newAgency.name,
      status: 'ACTIVE',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };
    USERS.push(newUser);

    pushNotification({
      type: 'PARTNER_REGISTERED',
      title: 'New Partner Agency Registered',
      message: `${newAgency.name} (${newAgency.country}) self-registered for partner portal access.`,
      targetRoles: ['ADMIN', 'STAFF'],
      linkTo: '/agency/partners',
      actorUserId: newUser.id,
    });

    const baseClaims = {
      sub: newUser.id,
      email: newUser.email,
      fullName: newUser.fullName,
      role: newUser.role,
      agencyId: newUser.agencyId,
      agencyName: newUser.agencyName,
    };

    const accessToken = signJwt({ ...baseClaims, type: 'access' }, 900);
    const refreshToken = signJwt({ ...baseClaims, type: 'refresh' }, 7 * 24 * 3600);

    res.cookie('meridian_refresh', refreshToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    res.status(201).json({
      accessToken,
      expiresInSeconds: 900,
      user: toPublicUser(newUser),
    });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.clearCookie('meridian_refresh', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
    res.json({ ok: true });
  });

  // --- Internal Agency Dashboard ---
  app.get(
    '/api/dashboard/summary',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (_req: AuthedRequest, res: Response) => {
      const expiring30 = APPLICANTS.filter(
        (a) => isDocExpiringWithin(a.passportExpiryDate, 30) || isDocExpiringWithin(a.visaExpiryDate, 30),
      ).length;
      const expiring60 = APPLICANTS.filter(
        (a) => isDocExpiringWithin(a.passportExpiryDate, 60) || isDocExpiringWithin(a.visaExpiryDate, 60),
      ).length;

      res.json({
        totalApplicants: APPLICANTS.length,
        readyForPartnerCount: APPLICANTS.filter((a) => a.placementStatus === 'READY_FOR_PARTNER').length,
        heldOrPickedCount: APPLICANTS.filter(
          (a) => a.placementStatus === 'HELD' || a.placementStatus === 'PICKED' || a.placementStatus === 'VISA_PROCESSING',
        ).length,
        deployedCount: APPLICANTS.filter((a) => a.placementStatus === 'DEPLOYED').length + 36,
        expiringDocs30DaysCount: expiring30,
        expiringDocs60DaysCount: expiring60,
        recentActivity: AUDIT_EVENTS.slice(0, 10),
      });
    },
  );

  // --- Internal Applicants Directory & Profile ---
  app.get(
    '/api/applicants',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const search = String(req.query.search || '').toLowerCase().trim();
      const status = String(req.query.status || '').trim();
      const jobCategory = String(req.query.jobCategory || '').trim();
      const country = String(req.query.country || '').trim();
      const language = String(req.query.language || '').trim();
      const verificationState = String(req.query.verificationState || 'ALL');
      const expiringOnly = req.query.expiringOnly === 'true';
      const managedBy = String(req.query.managedBy || '').trim();

      if (managedBy && req.authUser?.role !== 'ADMIN') {
        res.status(403).json({
          status: 403,
          code: 'FORBIDDEN',
          message: 'Only agency administrators can filter candidates by staff/CV owner.',
        });
        return;
      }

      let list = APPLICANTS.map(getApplicantSummaryWithCounts);

      if (search) {
        list = list.filter(
          (a) =>
            a.fullName.toLowerCase().includes(search) ||
            a.referenceCode.toLowerCase().includes(search) ||
            a.passportNumber.toLowerCase().includes(search) ||
            a.jobTitle.toLowerCase().includes(search) ||
            a.skills.some((s) => s.toLowerCase().includes(search)),
        );
      }
      if (status) {
        list = list.filter((a) => a.placementStatus === status);
      }
      if (jobCategory) {
        list = list.filter((a) => a.jobCategory === jobCategory);
      }
      if (country) {
        list = list.filter((a) => a.preferredCountries.includes(country));
      }
      if (language) {
        list = list.filter((a) => a.languages.some((l) => l.language === language));
      }
      if (verificationState === 'FULLY_VERIFIED') {
        list = list.filter((a) => a.documentsTotalCount > 0 && a.documentsVerifiedCount === a.documentsTotalCount);
      } else if (verificationState === 'PENDING_DOCS') {
        list = list.filter((a) => a.documentsVerifiedCount < a.documentsTotalCount);
      } else if (verificationState === 'HAS_REJECTED') {
        list = list.filter((a) =>
          DOCUMENTS.some((d) => d.applicantId === a.id && d.verificationStatus === 'REJECTED'),
        );
      }
      if (expiringOnly) {
        list = list.filter(
          (a) => isDocExpiringWithin(a.passportExpiryDate, 60) || isDocExpiringWithin(a.visaExpiryDate, 60),
        );
      }
      if (managedBy) {
        const matchedUser = USERS.find(
          (u) => u.id === managedBy || u.fullName.toLowerCase() === managedBy.toLowerCase(),
        );
        const managedLower = managedBy.toLowerCase();
        list = list.filter((a) => {
          if (
            a.cvUploadedByUserId === managedBy ||
            a.managedByUserId === managedBy ||
            a.createdByUserId === managedBy
          ) {
            return true;
          }
          if (matchedUser) {
            const targetName = matchedUser.fullName.toLowerCase();
            if (
              a.cvUploadedByName?.toLowerCase() === targetName ||
              a.managedByName?.toLowerCase() === targetName ||
              a.createdByName?.toLowerCase() === targetName
            ) {
              return true;
            }
          }
          return DOCUMENTS.some(
            (d) =>
              d.applicantId === a.id &&
              d.documentType === 'CV' &&
              (d.uploadedByUserId === managedBy ||
                (matchedUser
                  ? d.uploadedBy.toLowerCase() === matchedUser.fullName.toLowerCase()
                  : d.uploadedBy.toLowerCase() === managedLower)),
          );
        });
      }

      res.json({
        items: list,
        total: list.length,
        page: 1,
        pageSize: 50,
      });
    },
  );

  app.post(
    '/api/applicants',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as Partial<Applicant>;
      const id = `app-${Date.now()}`;
      const newApplicant: Applicant = {
        id,
        referenceCode: body.referenceCode?.trim() || `APP-2026-${Math.floor(500 + Math.random() * 499)}`,
        fullName: body.fullName || 'Unnamed Applicant',
        age: Number(body.age) || 28,
        gender: body.gender || 'FEMALE',
        nationality: body.nationality || 'Ethiopia',
        email: body.email?.trim() || '—',
        phone: body.phone || '+1 000 000 0000',
        religion: body.religion?.trim() || undefined,
        dateOfBirth: body.dateOfBirth?.trim() || undefined,
        placeOfBirth: body.placeOfBirth?.trim() || undefined,
        address: body.address?.trim() || undefined,
        maritalStatus: body.maritalStatus?.trim() || undefined,
        childrenCount: typeof body.childrenCount === 'number' ? body.childrenCount : undefined,
        heightCm: typeof body.heightCm === 'number' ? body.heightCm : undefined,
        weightKg: typeof body.weightKg === 'number' ? body.weightKg : undefined,
        contractPeriod: body.contractPeriod?.trim() || undefined,
        jobCategory: body.jobCategory || 'Live-In Housemaid',
        jobTitle: body.jobTitle || 'Live-In Housemaid & Housekeeper',
        experienceYears: typeof body.experienceYears === 'number' ? body.experienceYears : 0,
        educationLevel: body.educationLevel || 'Secondary Certificate',
        skills: Array.isArray(body.skills) ? body.skills : [],
        languages:
          Array.isArray(body.languages) && body.languages.length > 0
            ? body.languages
            : [{ language: 'English', proficiency: 'CONVERSATIONAL' }],
        preferredCountries: Array.isArray(body.preferredCountries) ? body.preferredCountries : ['UAE'],
        monthlySalary: body.monthlySalary?.trim() || 'Negotiable',
        passportNumber: body.passportNumber || 'PENDING',
        passportIssueDate: body.passportIssueDate?.trim() || undefined,
        passportPlaceOfIssue: body.passportPlaceOfIssue?.trim() || undefined,
        passportExpiryDate: body.passportExpiryDate || daysFromNowIso(365),
        visaExpiryDate: null,
        bio: body.bio || '',
        placementStatus: 'REGISTERED',
        hasVideo: false,
        documentsVerifiedCount: 0,
        documentsTotalCount: 0,
        createdByUserId: req.authUser!.sub,
        createdByName: req.authUser!.fullName,
        managedByUserId: req.authUser!.sub,
        managedByName: req.authUser!.fullName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      APPLICANTS.unshift(newApplicant);
      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: id,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: 'Applicant Registered',
        details: `Created registry file ${newApplicant.referenceCode} for ${newApplicant.fullName}.`,
        stageTo: 'REGISTERED',
      });

      pushNotification({
        type: 'STATUS_CHANGED',
        title: 'New Applicant Registered',
        message: `${newApplicant.fullName} (${newApplicant.referenceCode}) registered by ${req.authUser!.fullName}.`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: newApplicant.id,
        linkTo: `/agency/applicants/${newApplicant.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.status(201).json(newApplicant);
    },
  );

  app.get(
    '/api/applicants/:id',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const found = APPLICANTS.find((a) => a.id === req.params.id);
      if (!found) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Applicant not found' });
        return;
      }
      const summary = getApplicantSummaryWithCounts(found);
      const docs = DOCUMENTS.filter((d) => d.applicantId === found.id).map(
        ({ storageKind: _k, storageRef: _r, ...doc }) => doc,
      );
      const auditLog = AUDIT_EVENTS.filter((e) => e.applicantId === found.id);
      res.json({ ...summary, documents: docs, auditLog });
    },
  );

  app.patch(
    '/api/applicants/:id',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const idx = APPLICANTS.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Applicant not found' });
        return;
      }
      const patch = req.body as Partial<Applicant>;
      APPLICANTS[idx] = {
        ...APPLICANTS[idx],
        ...patch,
        visaExpiryDate:
          patch.visaExpiryDate === '' ? null : (patch.visaExpiryDate ?? APPLICANTS[idx].visaExpiryDate),
        id: APPLICANTS[idx].id,
        createdByUserId: APPLICANTS[idx].createdByUserId,
        createdByName: APPLICANTS[idx].createdByName,
        managedByUserId: req.authUser!.sub,
        managedByName: req.authUser!.fullName,
        updatedAt: new Date().toISOString(),
      };
      res.json(getApplicantSummaryWithCounts(APPLICANTS[idx]));
    },
  );

  app.patch(
    '/api/applicants/:id/status',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const idx = APPLICANTS.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Applicant not found' });
        return;
      }
      const { placementStatus, note } = req.body as { placementStatus: PlacementStatus; note?: string };
      const prev = APPLICANTS[idx].placementStatus;
      APPLICANTS[idx].placementStatus = placementStatus;
      APPLICANTS[idx].managedByUserId = req.authUser!.sub;
      APPLICANTS[idx].managedByName = req.authUser!.fullName;
      APPLICANTS[idx].updatedAt = new Date().toISOString();

      if (placementStatus === 'READY_FOR_PARTNER') {
        APPLICANTS[idx].heldByAgencyId = null;
        APPLICANTS[idx].heldByAgencyName = null;
        APPLICANTS[idx].holdExpiresAt = null;
        APPLICANTS[idx].pickedByAgencyId = null;
        APPLICANTS[idx].pickedByAgencyName = null;
        APPLICANTS[idx].partnerPickStage = null;
      }

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: APPLICANTS[idx].id,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: 'Stage Transitioned',
        details: note || `Moved from ${prev} to ${placementStatus}.`,
        stageFrom: prev,
        stageTo: placementStatus,
      });

      const appItem = APPLICANTS[idx];
      const assignedAgencyId = appItem.pickedByAgencyId || appItem.heldByAgencyId || undefined;
      pushNotification({
        type: 'STATUS_CHANGED',
        title: 'Candidate Stage Updated',
        message: `${appItem.fullName} (${appItem.referenceCode}) moved from ${prev.replace(/_/g, ' ')} to ${placementStatus.replace(/_/g, ' ')}.`,
        targetRoles:
          placementStatus === 'READY_FOR_PARTNER' || assignedAgencyId
            ? ['ADMIN', 'STAFF', 'PARTNER_AGENCY']
            : ['ADMIN', 'STAFF'],
        targetAgencyId: placementStatus === 'READY_FOR_PARTNER' ? undefined : assignedAgencyId,
        applicantId: appItem.id,
        linkTo:
          placementStatus === 'READY_FOR_PARTNER'
            ? `/agency/applicants/${appItem.id}`
            : `/agency/applicants/${appItem.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.json(getApplicantSummaryWithCounts(APPLICANTS[idx]));
    },
  );

  // --- Presigned Document Upload & Verification ---
  app.post(
    '/api/documents/presigned-upload',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const { applicantId, documentType, fileName } = req.body as {
        applicantId: string;
        documentType: string;
        fileName: string;
      };
      const cleanName = path.basename(fileName || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
      const storageKey = `${applicantId}_${documentType}_${Date.now()}_${cleanName}`;
      const uploadToken = signPresignedToken({ storageKey }, 300);

      res.json({
        uploadUrl: `/api/storage/upload/${uploadToken}`,
        storageKey,
        expiresInSeconds: 300,
      });
    },
  );

  app.post(
    '/api/applicants/:id/documents/complete',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const applicant = APPLICANTS.find((a) => a.id === req.params.id);
      if (!applicant) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Applicant not found' });
        return;
      }

      const {
        documentType,
        fileName,
        mimeType,
        fileSizeBytes,
        storageKey,
        expiryDate,
        approvedForPartnerView,
      } = req.body;

      const docId = `doc-${Date.now()}`;
      const newDoc: InternalDocumentRecord = {
        id: docId,
        applicantId: applicant.id,
        documentType,
        fileName,
        mimeType,
        fileSizeBytes: Number(fileSizeBytes) || 1024,
        verificationStatus: 'PENDING',
        rejectionReason: null,
        approvedForPartnerView: Boolean(approvedForPartnerView),
        expiryDate: expiryDate || null,
        uploadedAt: new Date().toISOString(),
        uploadedBy: req.authUser!.fullName,
        uploadedByUserId: req.authUser!.sub,
        storageKind: 'UPLOADED_FILE',
        storageRef: path.basename(storageKey),
      };

      DOCUMENTS.unshift(newDoc);
      if (documentType === 'PROFILE_PHOTO') applicant.photoDocumentId = docId;
      if (documentType === 'INTRO_VIDEO') {
        applicant.videoDocumentId = docId;
        applicant.hasVideo = true;
      }
      if (documentType === 'CV') {
        applicant.cvDocumentId = docId;
        applicant.cvUploadedByUserId = req.authUser!.sub;
        applicant.cvUploadedByName = req.authUser!.fullName;
      }
      applicant.managedByUserId = req.authUser!.sub;
      applicant.managedByName = req.authUser!.fullName;
      applicant.updatedAt = new Date().toISOString();

      syncApplicantExpiryFromDocument({
        applicant,
        documentType,
        fileName,
        expiryDate: expiryDate || null,
        actorUserId: req.authUser!.sub,
      });

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: applicant.id,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: `Uploaded ${String(documentType).replace(/_/g, ' ')}`,
        details: `Uploaded ${fileName} via presigned storage URL.`,
      });

      pushNotification({
        type: 'DOCUMENT_UPLOADED',
        title: `${String(documentType).replace(/_/g, ' ')} Uploaded`,
        message: `${req.authUser!.fullName} uploaded ${fileName} for ${applicant.fullName}.`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: applicant.id,
        linkTo: `/agency/applicants/${applicant.id}`,
        actorUserId: req.authUser!.sub,
      });

      const { storageKind: _k, storageRef: _r, ...publicDoc } = newDoc;
      res.status(201).json(publicDoc);
    },
  );

  app.patch(
    '/api/documents/:id/verify',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const doc = DOCUMENTS.find((d) => d.id === req.params.id);
      if (!doc) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
        return;
      }
      const { verificationStatus, rejectionReason, approvedForPartnerView } = req.body;
      doc.verificationStatus = verificationStatus;
      doc.rejectionReason = verificationStatus === 'REJECTED' ? rejectionReason || 'Rejected' : null;
      doc.verifiedAt = new Date().toISOString();
      doc.verifiedBy = req.authUser!.fullName;
      if (typeof approvedForPartnerView === 'boolean') {
        doc.approvedForPartnerView = approvedForPartnerView;
      }
      if (doc.documentType === 'CV') {
        const owner = APPLICANTS.find((a) => a.id === doc.applicantId);
        if (owner) {
          owner.managedByUserId = req.authUser!.sub;
          owner.managedByName = req.authUser!.fullName;
          owner.updatedAt = new Date().toISOString();
        }
      }

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: doc.applicantId,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: `Document ${verificationStatus === 'VERIFIED' ? 'Verified' : 'Rejected'}`,
        details: `${doc.fileName}${doc.rejectionReason ? ` — ${doc.rejectionReason}` : ''}`,
      });

      const docOwner = APPLICANTS.find((a) => a.id === doc.applicantId);
      const docAssignedAgency =
        docOwner?.pickedByAgencyId || docOwner?.heldByAgencyId || undefined;
      pushNotification({
        type: verificationStatus === 'VERIFIED' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED',
        title: `Document ${verificationStatus === 'VERIFIED' ? 'Verified' : 'Rejected'}`,
        message: `${doc.fileName} for ${docOwner?.fullName || 'Applicant'} was ${
          verificationStatus === 'VERIFIED' ? 'verified' : `rejected (${doc.rejectionReason || 'check vault'})`
        }.`,
        targetRoles:
          docAssignedAgency && doc.approvedForPartnerView
            ? ['ADMIN', 'STAFF', 'PARTNER_AGENCY']
            : ['ADMIN', 'STAFF'],
        targetAgencyId: docAssignedAgency,
        applicantId: doc.applicantId,
        linkTo: `/agency/applicants/${doc.applicantId}`,
        actorUserId: req.authUser!.sub,
      });

      const { storageKind: _k, storageRef: _r, ...publicDoc } = doc;
      res.json(publicDoc);
    },
  );

  app.patch(
    '/api/documents/:id/partner-visibility',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const doc = DOCUMENTS.find((d) => d.id === req.params.id);
      if (!doc) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
        return;
      }
      doc.approvedForPartnerView = Boolean(req.body.approvedForPartnerView);
      if (doc.documentType === 'CV') {
        const owner = APPLICANTS.find((a) => a.id === doc.applicantId);
        if (owner) {
          owner.managedByUserId = req.authUser!.sub;
          owner.managedByName = req.authUser!.fullName;
          owner.updatedAt = new Date().toISOString();
        }
      }
      const { storageKind: _k, storageRef: _r, ...publicDoc } = doc;
      res.json(publicDoc);
    },
  );

  app.post(
    '/api/documents/:id/parse-cv',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    async (req: AuthedRequest, res: Response) => {
      const doc = DOCUMENTS.find((d) => d.id === req.params.id);
      if (!doc) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
        return;
      }
      if (!ALLOWED_CV_MIME_TYPES.has(doc.mimeType)) {
        res.status(400).json({
          status: 400,
          code: 'UNSUPPORTED_CV_FORMAT',
          message: 'CV extraction supports uploaded PDF, JPG, PNG, or WebP files.',
        });
        return;
      }
      if (doc.storageKind !== 'UPLOADED_FILE') {
        res.status(400).json({
          status: 400,
          code: 'NOT_EXTRACTABLE',
          message: 'Only uploaded PDF or image CV files can be scanned for auto-fill.',
        });
        return;
      }

      const safeFile = path.basename(doc.storageRef);
      const resolvedPath = path.resolve(UPLOAD_DIR, safeFile);
      if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ status: 404, code: 'FILE_MISSING', message: 'Stored CV file not found' });
        return;
      }

      try {
        const buffer = fs.readFileSync(resolvedPath);
        const extracted = await extractApplicantFromCv({
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          dataBase64: buffer.toString('base64'),
        });
        const owner = APPLICANTS.find((a) => a.id === doc.applicantId);
        if (owner) {
          owner.managedByUserId = req.authUser!.sub;
          owner.managedByName = req.authUser!.fullName;
          owner.updatedAt = new Date().toISOString();
        }
        res.json(extracted);
      } catch (err: unknown) {
        const e = err as Error & { status?: number; code?: string };
        const status = e.status || 500;
        res.status(status).json({
          status,
          code: e.code || 'CV_EXTRACTION_FAILED',
          message: e.message || 'Could not extract structured fields from stored CV.',
        });
      }
    },
  );

  app.post(
    '/api/documents/:id/parse-expiry',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    async (req: AuthedRequest, res: Response) => {
      const doc = DOCUMENTS.find((d) => d.id === req.params.id);
      if (!doc) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
        return;
      }
      if (!ALLOWED_CV_MIME_TYPES.has(doc.mimeType)) {
        res.status(400).json({
          status: 400,
          code: 'UNSUPPORTED_DOCUMENT_FORMAT',
          message: 'Expiry extraction supports uploaded PDF, JPG, PNG, or WebP files.',
        });
        return;
      }

      let resolvedPath: string | null = null;
      if (doc.storageKind === 'UPLOADED_FILE') {
        const safeFile = path.basename(doc.storageRef);
        const candidate = path.resolve(UPLOAD_DIR, safeFile);
        if (candidate.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(candidate)) {
          resolvedPath = candidate;
        }
      } else if (doc.storageKind === 'SEED_IMAGE') {
        const safeFile = path.basename(doc.storageRef);
        const candidate = path.resolve(IMAGES_DIR, safeFile);
        if (candidate.startsWith(IMAGES_DIR + path.sep) && fs.existsSync(candidate)) {
          resolvedPath = candidate;
        }
      }

      if (!resolvedPath) {
        res.status(404).json({
          status: 404,
          code: 'FILE_MISSING',
          message: 'Stored document file not found for expiry scanning',
        });
        return;
      }

      try {
        const buffer = fs.readFileSync(resolvedPath);
        const extracted = await extractTravelDocumentMetadata({
          documentType: doc.documentType,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          dataBase64: buffer.toString('base64'),
        });

        if (extracted.expiryDate) {
          doc.expiryDate = extracted.expiryDate;
        }

        const owner = APPLICANTS.find((a) => a.id === doc.applicantId);
        if (owner) {
          owner.managedByUserId = req.authUser!.sub;
          owner.managedByName = req.authUser!.fullName;
          owner.updatedAt = new Date().toISOString();
          syncApplicantExpiryFromDocument({
            applicant: owner,
            documentType: doc.documentType,
            fileName: doc.fileName,
            expiryDate: extracted.expiryDate || doc.expiryDate,
            passportNumber: extracted.passportNumber,
            actorUserId: req.authUser!.sub,
          });
        }

        if (extracted.expiryDate) {
          AUDIT_EVENTS.unshift({
            id: `evt-${Date.now()}`,
            applicantId: doc.applicantId,
            timestamp: new Date().toISOString(),
            actorName: req.authUser!.fullName,
            actorRole: req.authUser!.role,
            action: `Read ${doc.documentType.replace(/_/g, ' ')} Expiry`,
            details: `Extracted expiry date ${extracted.expiryDate}${
              extracted.documentNumber ? ` (Doc #${extracted.documentNumber})` : ''
            } from ${doc.fileName}.`,
          });
        }

        const { storageKind: _k, storageRef: _r, ...publicDoc } = doc;
        res.json({ document: publicDoc, extracted });
      } catch (err: unknown) {
        const e = err as Error & { status?: number; code?: string };
        const status = e.status || 500;
        res.status(status).json({
          status,
          code: e.code || 'DOCUMENT_EXPIRY_EXTRACTION_FAILED',
          message: e.message || 'Could not extract expiry date from stored document.',
        });
      }
    },
  );

  // --- On-Demand Presigned URL Generation & Streaming ---
  app.get('/api/documents/:id/presigned-url', requireAuth, (req: AuthedRequest, res: Response) => {
    const doc = DOCUMENTS.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
      return;
    }

    if (req.authUser!.role === 'PARTNER_AGENCY' && !doc.approvedForPartnerView) {
      res.status(403).json({
        status: 403,
        code: 'PARTNER_ACCESS_DENIED',
        message: 'Document is not approved for partner view',
      });
      return;
    }

    const ttlSeconds = Math.min(300, Math.max(15, Number(req.query.ttlSeconds) || 60));
    const token = signPresignedToken({ documentId: doc.id }, ttlSeconds);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

    res.json({
      documentId: doc.id,
      url: `/api/storage/presigned/${token}`,
      mimeType: doc.mimeType,
      fileName: doc.fileName,
      expiresAt,
      expiresInSeconds: ttlSeconds,
    });
  });

  app.get('/api/storage/presigned/:token', (req: Request, res: Response) => {
    const payload = verifyPresignedToken<{ documentId: string; exp: number }>(req.params.token);
    if (!payload) {
      res.status(403).json({
        status: 403,
        code: 'PRESIGNED_URL_EXPIRED',
        message: 'This presigned document URL has expired. Request a new link.',
      });
      return;
    }

    const doc = DOCUMENTS.find((d) => d.id === payload.documentId);
    if (!doc) {
      res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Document not found' });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');

    if (doc.storageKind === 'GENERATED_CV') {
      const appRecord = APPLICANTS.find((a) => a.id === doc.storageRef);
      const html = appRecord
        ? buildGeneratedCvHtml(appRecord)
        : '<html><body>Document unavailable</body></html>';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
      return;
    }

    let baseDir = UPLOAD_DIR;
    if (doc.storageKind === 'SEED_IMAGE') baseDir = IMAGES_DIR;
    if (doc.storageKind === 'SEED_VIDEO') baseDir = VIDEO_SEED_DIR;

    const safeFile = path.basename(doc.storageRef);
    const resolvedPath = path.resolve(baseDir, safeFile);
    if (!resolvedPath.startsWith(baseDir + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ status: 404, code: 'FILE_MISSING', message: 'Stored object not found' });
      return;
    }

    const stat = fs.statSync(resolvedPath);
    const range = req.headers.range;
    if (range && doc.mimeType.startsWith('video/')) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': doc.mimeType,
      });
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(resolvedPath).pipe(res);
  });

  // --- Partner Agencies & Quotas (Internal) ---
  app.get(
    '/api/agencies',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (_req: AuthedRequest, res: Response) => {
      res.json(AGENCIES);
    },
  );

  app.post(
    '/api/agencies',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as {
        name?: string;
        registrationNumber?: string;
        country?: string;
        contactPerson?: string;
        contactEmail?: string;
        contactPhone?: string;
        logoUrl?: string;
        allowedCountries?: string[];
        allowedCategories?: string[];
        initialUserPassword?: string;
      };

      const name = String(body.name || '').trim();
      const registrationNumber = String(body.registrationNumber || '').trim();
      const country = String(body.country || '').trim();
      const contactPerson = String(body.contactPerson || '').trim();
      const contactEmail = String(body.contactEmail || '').trim().toLowerCase();
      const contactPhone = body.contactPhone ? String(body.contactPhone).trim() : undefined;
      const logoUrl = sanitizeAgencyLogoUrl(body.logoUrl);
      const initialUserPassword = body.initialUserPassword ? String(body.initialUserPassword) : '';

      if (
        name.length < 2 ||
        registrationNumber.length < 3 ||
        country.length < 2 ||
        contactPerson.length < 2 ||
        !contactEmail.includes('@')
      ) {
        res.status(400).json({
          status: 400,
          code: 'VALIDATION_ERROR',
          message: 'Agency name, registration number, country, contact person, and valid contact email are required.',
        });
        return;
      }

      if (AGENCIES.some((a) => a.registrationNumber.toLowerCase() === registrationNumber.toLowerCase())) {
        res.status(409).json({
          status: 409,
          code: 'AGENCY_EXISTS',
          message: 'A partner agency with this registration number already exists.',
        });
        return;
      }

      if (initialUserPassword) {
        if (req.authUser?.role !== 'ADMIN') {
          res.status(403).json({
            status: 403,
            code: 'FORBIDDEN',
            message: 'Only administrators can provision portal login accounts while creating a partner agency.',
          });
          return;
        }
        if (initialUserPassword.length < 8) {
          res.status(400).json({
            status: 400,
            code: 'VALIDATION_ERROR',
            message: 'Initial partner portal password must be at least 8 characters.',
          });
          return;
        }
        if (USERS.some((u) => u.email.toLowerCase() === contactEmail)) {
          res.status(409).json({
            status: 409,
            code: 'EMAIL_EXISTS',
            message: 'A user account with this contact email already exists.',
          });
          return;
        }
      }

      const allowedCountries =
        Array.isArray(body.allowedCountries) && body.allowedCountries.length > 0
          ? body.allowedCountries.map((c) => String(c).trim()).filter(Boolean)
          : [country];

      const allowedCategories =
        Array.isArray(body.allowedCategories) && body.allowedCategories.length > 0
          ? body.allowedCategories.map((c) => String(c).trim()).filter(Boolean)
          : ['Live-In Housemaid', 'General Housekeeping'];

      const nowIso = new Date().toISOString();
      const newAgency: PartnerAgency = {
        id: `ag-${Date.now()}`,
        name,
        registrationNumber,
        country,
        contactPerson,
        contactEmail,
        contactPhone,
        logoUrl,
        allowedCountries,
        allowedCategories,
        activeHoldsCount: 0,
        confirmedPicksCount: 0,
        deployedCount: 0,
        status: 'ACTIVE',
        registeredAt: nowIso,
        quotas: [],
      };
      AGENCIES.unshift(newAgency);

      let createdUser: ReturnType<typeof toPublicUser> | undefined;
      if (initialUserPassword) {
        const { salt, hash } = hashPassword(initialUserPassword);
        const newUser: StoredUser = {
          id: `usr-partner-${Date.now()}`,
          email: contactEmail,
          fullName: contactPerson,
          role: 'PARTNER_AGENCY',
          agencyId: newAgency.id,
          agencyName: newAgency.name,
          status: 'ACTIVE',
          passwordSalt: salt,
          passwordHash: hash,
          createdAt: nowIso,
          lastLoginAt: null,
        };
        USERS.push(newUser);
        createdUser = toPublicUser(newUser);
      }

      pushNotification({
        type: 'PARTNER_REGISTERED',
        title: 'Partner Agency Added',
        message: `${newAgency.name} (${newAgency.country}) was registered by ${req.authUser!.fullName}.`,
        targetRoles: ['ADMIN', 'STAFF'],
        linkTo: '/agency/partners',
        actorUserId: req.authUser!.sub,
      });

      res.status(201).json({ agency: newAgency, createdUser });
    },
  );

  app.patch(
    '/api/agencies/:id',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const agency = AGENCIES.find((a) => a.id === req.params.id);
      if (!agency) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Agency not found' });
        return;
      }
      const body = req.body as {
        name?: string;
        country?: string;
        contactPerson?: string;
        contactEmail?: string;
        contactPhone?: string;
        logoUrl?: string | null;
        allowedCountries?: string[];
        allowedCategories?: string[];
      };

      if (body.name && body.name.trim().length >= 2) {
        agency.name = body.name.trim();
        USERS.forEach((u) => {
          if (u.agencyId === agency.id) {
            u.agencyName = agency.name;
          }
        });
      }
      if (body.country && body.country.trim().length >= 2) {
        agency.country = body.country.trim();
      }
      if (body.contactPerson && body.contactPerson.trim().length >= 2) {
        agency.contactPerson = body.contactPerson.trim();
      }
      if (body.contactEmail && body.contactEmail.includes('@')) {
        agency.contactEmail = body.contactEmail.trim().toLowerCase();
      }
      if (typeof body.contactPhone === 'string') {
        agency.contactPhone = body.contactPhone.trim() || undefined;
      }
      if ('logoUrl' in body) {
        if (body.logoUrl === null || body.logoUrl === '') {
          agency.logoUrl = undefined;
        } else {
          const sanitized = sanitizeAgencyLogoUrl(body.logoUrl);
          if (!sanitized) {
            res.status(400).json({
              status: 400,
              code: 'VALIDATION_ERROR',
              message: 'Partner agency logo must be a valid image data URI or URL under 2 MB.',
            });
            return;
          }
          agency.logoUrl = sanitized;
        }
      }
      if (Array.isArray(body.allowedCountries) && body.allowedCountries.length > 0) {
        agency.allowedCountries = body.allowedCountries.map((c) => String(c).trim()).filter(Boolean);
      }
      if (Array.isArray(body.allowedCategories) && body.allowedCategories.length > 0) {
        agency.allowedCategories = body.allowedCategories.map((c) => String(c).trim()).filter(Boolean);
      }

      res.json(agency);
    },
  );

  app.post(
    '/api/agencies/:id/quotas',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const agency = AGENCIES.find((a) => a.id === req.params.id);
      if (!agency) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Agency not found' });
        return;
      }
      const quota = {
        id: `qt-${Date.now()}`,
        agencyId: agency.id,
        jobCategory: String(req.body.jobCategory || 'Live-In Housemaid'),
        targetCountry: String(req.body.targetCountry || 'UAE'),
        openQuota: Number(req.body.openQuota) || 10,
        filledCount: 0,
        salaryBand: String(req.body.salaryBand || '2,000 - 2,800 AED'),
        deadlineDate: String(req.body.deadlineDate || daysFromNowIso(90)),
      };
      agency.quotas.push(quota);
      res.status(201).json(quota);
    },
  );

  app.patch(
    '/api/agencies/:id/status',
    requireAuth,
    requireRole('ADMIN', 'STAFF'),
    (req: AuthedRequest, res: Response) => {
      const agency = AGENCIES.find((a) => a.id === req.params.id);
      if (!agency) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Agency not found' });
        return;
      }
      const nextStatus = req.body.status;
      if (nextStatus === 'ACTIVE' || nextStatus === 'PENDING_APPROVAL' || nextStatus === 'SUSPENDED') {
        agency.status = nextStatus;
      }
      res.json(agency);
    },
  );

  // --- Admin User Directory & Management ---
  app.get(
    '/api/users',
    requireAuth,
    requireRole('ADMIN'),
    (req: AuthedRequest, res: Response) => {
      const search = String(req.query.search || '').toLowerCase().trim();
      const role = String(req.query.role || '').trim();
      const status = String(req.query.status || '').trim();

      let list = USERS.map(toPublicUser);
      if (search) {
        list = list.filter(
          (u) =>
            u.fullName.toLowerCase().includes(search) ||
            u.email.toLowerCase().includes(search) ||
            (u.agencyName && u.agencyName.toLowerCase().includes(search)),
        );
      }
      if (role && role !== 'ALL') {
        list = list.filter((u) => u.role === role);
      }
      if (status && status !== 'ALL') {
        list = list.filter((u) => u.status === status);
      }
      res.json(list);
    },
  );

  app.post(
    '/api/users',
    requireAuth,
    requireRole('ADMIN'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        agencyId?: string;
      };

      const fullName = String(body.fullName || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = body.role;

      if (
        fullName.length < 2 ||
        !email.includes('@') ||
        password.length < 8 ||
        (role !== 'ADMIN' && role !== 'STAFF' && role !== 'PARTNER_AGENCY')
      ) {
        res.status(400).json({
          status: 400,
          code: 'VALIDATION_ERROR',
          message: 'Full name, valid email, 8+ char password, and valid role are required.',
        });
        return;
      }

      if (USERS.some((u) => u.email.toLowerCase() === email)) {
        res.status(409).json({
          status: 409,
          code: 'EMAIL_EXISTS',
          message: 'A user with this email address already exists.',
        });
        return;
      }

      let agencyId: string | undefined;
      let agencyName: string | undefined;

      if (role === 'PARTNER_AGENCY') {
        const linkedAgency = AGENCIES.find((a) => a.id === body.agencyId);
        if (!linkedAgency) {
          res.status(400).json({
            status: 400,
            code: 'INVALID_AGENCY',
            message: 'Partner agency users must be linked to an accredited partner agency.',
          });
          return;
        }
        agencyId = linkedAgency.id;
        agencyName = linkedAgency.name;
      }

      const { salt, hash } = hashPassword(password);
      const newUser: StoredUser = {
        id: `usr-${Date.now()}`,
        email,
        fullName,
        role,
        agencyId,
        agencyName,
        status: 'ACTIVE',
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: new Date().toISOString(),
        lastLoginAt: null,
      };
      USERS.push(newUser);
      res.status(201).json(toPublicUser(newUser));
    },
  );

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireRole('ADMIN'),
    (req: AuthedRequest, res: Response) => {
      const target = USERS.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'User not found' });
        return;
      }

      const body = req.body as {
        fullName?: string;
        role?: UserRole;
        agencyId?: string;
        status?: 'ACTIVE' | 'SUSPENDED';
      };

      const isSelf = target.id === req.authUser?.sub;
      if (isSelf && body.status === 'SUSPENDED') {
        res.status(400).json({
          status: 400,
          code: 'SELF_LOCKOUT_BLOCKED',
          message: 'You cannot suspend your own active administrator account.',
        });
        return;
      }
      if (isSelf && body.role && body.role !== 'ADMIN') {
        res.status(400).json({
          status: 400,
          code: 'SELF_DEMOTE_BLOCKED',
          message: 'You cannot remove your own Administrator role while signed in.',
        });
        return;
      }

      if (body.fullName && body.fullName.trim().length >= 2) {
        target.fullName = body.fullName.trim();
      }

      const nextRole = body.role ?? target.role;
      if (nextRole !== 'ADMIN' && nextRole !== 'STAFF' && nextRole !== 'PARTNER_AGENCY') {
        res.status(400).json({ status: 400, code: 'VALIDATION_ERROR', message: 'Invalid role' });
        return;
      }

      if (nextRole === 'PARTNER_AGENCY') {
        const candidateAgencyId = body.agencyId ?? target.agencyId;
        const linkedAgency = AGENCIES.find((a) => a.id === candidateAgencyId);
        if (!linkedAgency) {
          res.status(400).json({
            status: 400,
            code: 'INVALID_AGENCY',
            message: 'Partner agency users must be linked to an accredited partner agency.',
          });
          return;
        }
        target.role = 'PARTNER_AGENCY';
        target.agencyId = linkedAgency.id;
        target.agencyName = linkedAgency.name;
      } else {
        target.role = nextRole;
        target.agencyId = undefined;
        target.agencyName = undefined;
      }

      if (body.status === 'ACTIVE' || body.status === 'SUSPENDED') {
        target.status = body.status;
      }

      res.json(toPublicUser(target));
    },
  );

  app.patch(
    '/api/users/:id/password',
    requireAuth,
    requireRole('ADMIN'),
    (req: AuthedRequest, res: Response) => {
      const target = USERS.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'User not found' });
        return;
      }
      const password = String((req.body as { password?: string }).password || '');
      if (password.length < 8) {
        res.status(400).json({
          status: 400,
          code: 'VALIDATION_ERROR',
          message: 'New password must be at least 8 characters.',
        });
        return;
      }
      const { salt, hash } = hashPassword(password);
      target.passwordSalt = salt;
      target.passwordHash = hash;
      res.json({ ok: true });
    },
  );

  app.delete(
    '/api/users/:id',
    requireAuth,
    requireRole('ADMIN'),
    (req: AuthedRequest, res: Response) => {
      const idx = USERS.findIndex((u) => u.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'User not found' });
        return;
      }
      const target = USERS[idx];
      if (target.id === req.authUser?.sub) {
        res.status(400).json({
          status: 400,
          code: 'SELF_DELETE_BLOCKED',
          message: 'You cannot delete your own active administrator account.',
        });
        return;
      }
      if (target.role === 'ADMIN') {
        const remainingAdmins = USERS.filter((u) => u.role === 'ADMIN' && u.id !== target.id);
        if (remainingAdmins.length === 0) {
          res.status(400).json({
            status: 400,
            code: 'LAST_ADMIN_BLOCKED',
            message: 'Cannot delete the last remaining system administrator.',
          });
          return;
        }
      }
      USERS.splice(idx, 1);
      res.json({ deleted: true });
    },
  );

  // --- Partner Agency Portal Endpoints (Strict Exclusivity) ---
  app.get(
    '/api/partner/candidates',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      // Strictly AVAILABLE pool only (READY_FOR_PARTNER)
      let pool = APPLICANTS.filter((a) => a.placementStatus === 'READY_FOR_PARTNER').map(
        getApplicantSummaryWithCounts,
      );

      const search = String(req.query.search || '').toLowerCase().trim();
      const jobCategory = String(req.query.jobCategory || '').trim();
      const minAge = req.query.minAge ? Number(req.query.minAge) : null;
      const maxAge = req.query.maxAge ? Number(req.query.maxAge) : null;
      const minExperience = req.query.minExperience ? Number(req.query.minExperience) : null;
      const language = String(req.query.language || '').trim();
      const education = String(req.query.education || '').trim().toLowerCase();
      const hasVideo = req.query.hasVideo === 'true';

      if (search) {
        pool = pool.filter(
          (a) =>
            a.fullName.toLowerCase().includes(search) ||
            a.jobTitle.toLowerCase().includes(search) ||
            a.skills.some((s) => s.toLowerCase().includes(search)),
        );
      }
      if (jobCategory) pool = pool.filter((a) => a.jobCategory === jobCategory);
      if (minAge !== null) pool = pool.filter((a) => a.age >= minAge);
      if (maxAge !== null) pool = pool.filter((a) => a.age <= maxAge);
      if (minExperience !== null) pool = pool.filter((a) => a.experienceYears >= minExperience);
      if (language) pool = pool.filter((a) => a.languages.some((l) => l.language === language));
      if (education) {
        pool = pool.filter((a) => a.educationLevel.toLowerCase().includes(education));
      }
      if (hasVideo) pool = pool.filter((a) => a.hasVideo);

      res.json(pool);
    },
  );

  app.get(
    '/api/partner/candidates/:id',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const candidate = APPLICANTS.find((a) => a.id === req.params.id);
      if (!candidate) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Candidate not found' });
        return;
      }

      const isMyHoldOrPick =
        candidate.heldByAgencyId === req.authUser!.agencyId ||
        candidate.pickedByAgencyId === req.authUser!.agencyId;

      if (candidate.placementStatus !== 'READY_FOR_PARTNER' && !isMyHoldOrPick) {
        res.status(409).json({
          status: 409,
          code: 'CANDIDATE_UNAVAILABLE',
          message: 'This applicant is currently reserved or picked by another agency.',
        });
        return;
      }

      const partnerDocs = DOCUMENTS.filter(
        (d) => d.applicantId === candidate.id && d.approvedForPartnerView,
      ).map(({ storageKind: _k, storageRef: _r, ...doc }) => doc);

      res.json({
        ...getApplicantSummaryWithCounts(candidate),
        documents: partnerDocs,
      });
    },
  );

  app.post(
    '/api/partner/candidates/:id/pick',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const candidate = APPLICANTS.find((a) => a.id === req.params.id);
      if (!candidate) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Candidate not found' });
        return;
      }

      const { mode, simulateConflict, notes } = req.body as {
        mode: 'HOLD' | 'PICK';
        simulateConflict?: boolean;
        notes?: string;
      };

      // Atomic check-and-lock simulation + explicit race condition test support
      if (simulateConflict || candidate.placementStatus !== 'READY_FOR_PARTNER') {
        res.status(409).json({
          status: 409,
          code: 'CONCURRENT_PICK_CONFLICT',
          message: 'This applicant was just picked by another agency',
        });
        return;
      }

      const agencyId = req.authUser!.agencyId || 'ag-alzahra';
      const agencyName = req.authUser!.agencyName || 'Partner Agency';

      if (mode === 'HOLD') {
        candidate.placementStatus = 'HELD';
        candidate.heldByAgencyId = agencyId;
        candidate.heldByAgencyName = agencyName;
        candidate.holdExpiresAt = hoursFromNowIso(24);
        candidate.partnerPickStage = 'HELD';
      } else {
        candidate.placementStatus = 'PICKED';
        candidate.pickedByAgencyId = agencyId;
        candidate.pickedByAgencyName = agencyName;
        candidate.holdExpiresAt = null;
        candidate.partnerPickStage = 'PICKED';
      }
      candidate.updatedAt = new Date().toISOString();

      const record: PartnerPickRecord = {
        pickId: `pick-${Date.now()}`,
        applicant: getApplicantSummaryWithCounts(candidate),
        stage: candidate.partnerPickStage,
        pickedAt: new Date().toISOString(),
        holdExpiresAt: candidate.holdExpiresAt,
        notes: notes || null,
      };
      PARTNER_PICKS.unshift(record);

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: candidate.id,
        timestamp: new Date().toISOString(),
        actorName: `${req.authUser!.fullName} (${agencyName})`,
        actorRole: 'PARTNER_AGENCY',
        action: mode === 'HOLD' ? 'Exclusive 24h Hold Placed' : 'Exclusive Selection Confirmed',
        details: notes || `Partner ${mode.toLowerCase()} executed atomically.`,
        stageFrom: 'READY_FOR_PARTNER',
        stageTo: candidate.placementStatus,
      });

      pushNotification({
        type: mode === 'HOLD' ? 'PARTNER_HOLD' : 'PARTNER_PICK',
        title: mode === 'HOLD' ? '24h Exclusive Hold Placed' : 'Exclusive Selection Confirmed',
        message: `${agencyName} ${mode === 'HOLD' ? 'placed a 24h hold on' : 'confirmed selection for'} ${candidate.fullName} (${candidate.referenceCode}).`,
        targetRoles: ['ADMIN', 'STAFF', 'PARTNER_AGENCY'],
        targetAgencyId: agencyId,
        applicantId: candidate.id,
        linkTo: `/agency/applicants/${candidate.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.status(201).json(record);
    },
  );

  app.get(
    '/api/partner/my-picks',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const agencyId = req.authUser!.agencyId;
      const myRecords = PARTNER_PICKS.filter(
        (rec) =>
          rec.applicant.heldByAgencyId === agencyId ||
          rec.applicant.pickedByAgencyId === agencyId,
      ).map((rec) => {
        const liveApp = APPLICANTS.find((a) => a.id === rec.applicant.id) || rec.applicant;
        const partnerDocs = DOCUMENTS.filter(
          (d) => d.applicantId === liveApp.id && d.approvedForPartnerView,
        ).map(({ storageKind: _k, storageRef: _r, ...doc }) => doc);
        return {
          ...rec,
          applicant: { ...getApplicantSummaryWithCounts(liveApp), documents: partnerDocs },
        };
      });
      res.json(myRecords);
    },
  );

  app.post(
    '/api/partner/my-picks/:applicantId/confirm',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const rec = PARTNER_PICKS.find((p) => p.applicant.id === req.params.applicantId);
      const appRecord = APPLICANTS.find((a) => a.id === req.params.applicantId);
      if (!rec || !appRecord) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Pick record not found' });
        return;
      }

      appRecord.placementStatus = 'PICKED';
      appRecord.pickedByAgencyId = req.authUser!.agencyId;
      appRecord.pickedByAgencyName = req.authUser!.agencyName;
      appRecord.heldByAgencyId = null;
      appRecord.heldByAgencyName = null;
      appRecord.holdExpiresAt = null;
      appRecord.partnerPickStage = 'PICKED';

      rec.stage = 'PICKED';
      rec.holdExpiresAt = null;
      rec.applicant = getApplicantSummaryWithCounts(appRecord);

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: appRecord.id,
        timestamp: new Date().toISOString(),
        actorName: `${req.authUser!.fullName} (${req.authUser!.agencyName})`,
        actorRole: 'PARTNER_AGENCY',
        action: 'Hold Confirmed to Pick',
        details: 'Partner confirmed selection from active 24h hold.',
        stageFrom: 'HELD',
        stageTo: 'PICKED',
      });

      pushNotification({
        type: 'PARTNER_PICK',
        title: 'Hold Confirmed to Selection',
        message: `${req.authUser!.agencyName || 'Partner agency'} confirmed selection for ${appRecord.fullName} (${appRecord.referenceCode}).`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: appRecord.id,
        linkTo: `/agency/applicants/${appRecord.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.json(rec);
    },
  );

  app.post(
    '/api/partner/my-picks/:applicantId/interview',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const rec = PARTNER_PICKS.find((p) => p.applicant.id === req.params.applicantId);
      const appRecord = APPLICANTS.find((a) => a.id === req.params.applicantId);
      if (!rec || !appRecord) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Pick record not found' });
        return;
      }

      rec.stage = 'INTERVIEW_REQUESTED';
      rec.interviewRequestedAt = new Date().toISOString();
      rec.interviewSlot = String(req.body.interviewSlot || '');
      rec.notes = String(req.body.notes || rec.notes || '');
      appRecord.partnerPickStage = 'INTERVIEW_REQUESTED';
      rec.applicant = getApplicantSummaryWithCounts(appRecord);

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: appRecord.id,
        timestamp: new Date().toISOString(),
        actorName: `${req.authUser!.fullName} (${req.authUser!.agencyName})`,
        actorRole: 'PARTNER_AGENCY',
        action: 'Interview Requested',
        details: `Requested slot: ${rec.interviewSlot}`,
      });

      pushNotification({
        type: 'INTERVIEW_REQUESTED',
        title: 'Candidate Interview Requested',
        message: `${req.authUser!.agencyName || 'Partner agency'} requested an interview for ${appRecord.fullName} (${rec.interviewSlot || 'slot pending'}).`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: appRecord.id,
        linkTo: `/agency/applicants/${appRecord.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.json(rec);
    },
  );

  app.post(
    '/api/partner/my-picks/:applicantId/release',
    requireAuth,
    requireRole('PARTNER_AGENCY'),
    (req: AuthedRequest, res: Response) => {
      const idx = PARTNER_PICKS.findIndex((p) => p.applicant.id === req.params.applicantId);
      const appRecord = APPLICANTS.find((a) => a.id === req.params.applicantId);
      if (idx === -1 || !appRecord) {
        res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Pick record not found' });
        return;
      }

      PARTNER_PICKS.splice(idx, 1);
      appRecord.placementStatus = 'READY_FOR_PARTNER';
      appRecord.heldByAgencyId = null;
      appRecord.heldByAgencyName = null;
      appRecord.pickedByAgencyId = null;
      appRecord.pickedByAgencyName = null;
      appRecord.holdExpiresAt = null;
      appRecord.partnerPickStage = null;

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: appRecord.id,
        timestamp: new Date().toISOString(),
        actorName: `${req.authUser!.fullName} (${req.authUser!.agencyName})`,
        actorRole: 'PARTNER_AGENCY',
        action: 'Hold Released to Pool',
        details: String(req.body.reason || 'Released back to available partner pool.'),
        stageFrom: 'HELD',
        stageTo: 'READY_FOR_PARTNER',
      });

      pushNotification({
        type: 'HOLD_RELEASED',
        title: 'Hold Released to Pool',
        message: `${req.authUser!.agencyName || 'Partner agency'} released ${appRecord.fullName} (${appRecord.referenceCode}) back to the pool.`,
        targetRoles: ['ADMIN', 'STAFF'],
        applicantId: appRecord.id,
        linkTo: `/agency/applicants/${appRecord.id}`,
        actorUserId: req.authUser!.sub,
      });

      res.json({ released: true });
    },
  );

  // --- Notifications Feed (Role-Scoped) ---
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const visible = getVisibleNotificationsForUser(user);
    const items = visible.slice(0, 40).map((n) => toPublicNotification(n, user));
    const unreadCount = visible.filter((n) => !n.readByUserIds.includes(user.sub)).length;
    res.json({ items, unreadCount });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const visible = getVisibleNotificationsForUser(user);
    const target = visible.find((n) => n.id === req.params.id);
    if (!target) {
      res.status(404).json({ status: 404, code: 'NOT_FOUND', message: 'Notification not found' });
      return;
    }
    if (!target.readByUserIds.includes(user.sub)) {
      target.readByUserIds.push(user.sub);
    }
    const unreadCount = visible.filter((n) => !n.readByUserIds.includes(user.sub)).length;
    res.json({ unreadCount });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const visible = getVisibleNotificationsForUser(user);
    for (const item of visible) {
      if (!item.readByUserIds.includes(user.sub)) {
        item.readByUserIds.push(user.sub);
      }
    }
    res.json({ unreadCount: 0 });
  });

  // ============================================================================
  // Vite Dev Middleware or Production Static Fallback
  // ============================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gesgar server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failure:', err);
  process.exit(1);
});
