import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  Applicant,
  ApplicantDocument,
  AuditEvent,
  AuthUser,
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
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-staff-1',
    email: 'staff@meridianmobility.org',
    fullName: 'Daniel Okafor',
    role: 'STAFF',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-partner-nordwerk',
    email: 'recruit@nordwerk.de',
    fullName: 'Henrik Weber',
    role: 'PARTNER_AGENCY',
    agencyId: 'ag-nordwerk',
    agencyName: 'NordWerk Industrial GmbH',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
  {
    id: 'usr-partner-gulfmed',
    email: 'talent@gulfmed.ae',
    fullName: 'Nadia Al-Hashimi',
    role: 'PARTNER_AGENCY',
    agencyId: 'ag-gulfmed',
    agencyName: 'GulfMed Healthcare Group',
    passwordSalt: demoPass.salt,
    passwordHash: demoPass.hash,
  },
];

const AGENCIES: PartnerAgency[] = [
  {
    id: 'ag-nordwerk',
    name: 'NordWerk Industrial GmbH',
    registrationNumber: 'DE-HRB-88412',
    country: 'Germany',
    contactPerson: 'Henrik Weber',
    contactEmail: 'recruit@nordwerk.de',
    allowedCountries: ['Germany', 'Netherlands'],
    allowedCategories: ['Industrial & Welding', 'Electrical & HVAC', 'Logistics & Transport'],
    activeHoldsCount: 1,
    confirmedPicksCount: 1,
    deployedCount: 14,
    status: 'ACTIVE',
    quotas: [
      {
        id: 'qt-101',
        agencyId: 'ag-nordwerk',
        jobCategory: 'Industrial & Welding',
        targetCountry: 'Germany',
        openQuota: 18,
        filledCount: 11,
        salaryBandUsd: '$2,600 - $3,400',
        deadlineDate: '2027-02-28',
      },
      {
        id: 'qt-102',
        agencyId: 'ag-nordwerk',
        jobCategory: 'Electrical & HVAC',
        targetCountry: 'Netherlands',
        openQuota: 12,
        filledCount: 5,
        salaryBandUsd: '$2,500 - $3,100',
        deadlineDate: '2027-03-15',
      },
    ],
  },
  {
    id: 'ag-gulfmed',
    name: 'GulfMed Healthcare Group',
    registrationNumber: 'AE-DHA-49201',
    country: 'UAE',
    contactPerson: 'Nadia Al-Hashimi',
    contactEmail: 'talent@gulfmed.ae',
    allowedCountries: ['UAE', 'Qatar', 'Singapore'],
    allowedCategories: ['Healthcare', 'Hospitality & Culinary'],
    activeHoldsCount: 0,
    confirmedPicksCount: 0,
    deployedCount: 22,
    status: 'ACTIVE',
    quotas: [
      {
        id: 'qt-201',
        agencyId: 'ag-gulfmed',
        jobCategory: 'Healthcare',
        targetCountry: 'UAE',
        openQuota: 25,
        filledCount: 19,
        salaryBandUsd: '$2,800 - $3,800',
        deadlineDate: '2027-01-31',
      },
    ],
  },
];

interface InternalDocumentRecord extends ApplicantDocument {
  storageKind: 'SEED_IMAGE' | 'SEED_VIDEO' | 'GENERATED_CV' | 'UPLOADED_FILE';
  storageRef: string;
}

const DOCUMENTS: InternalDocumentRecord[] = [
  // Liam Mercer (app-1)
  {
    id: 'doc-1-photo',
    applicantId: 'app-1',
    documentType: 'PROFILE_PHOTO',
    fileName: 'liam_mercer_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 245120,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-10T09:15:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_welder_1796037621569.jpg',
  },
  {
    id: 'doc-1-video',
    applicantId: 'app-1',
    documentType: 'INTRO_VIDEO',
    fileName: 'liam_mercer_tig_welding_demo.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1843200,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-10T09:20:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-10T11:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_welder.mp4',
  },
  {
    id: 'doc-1-cv',
    applicantId: 'app-1',
    documentType: 'CV',
    fileName: 'Liam_Mercer_6G_Welder_CV.html',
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
    fileName: 'liam_passport_biopage.jpg',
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
    storageRef: 'candidate_welder_1796037621569.jpg',
  },
  {
    id: 'doc-1-med',
    applicantId: 'app-1',
    documentType: 'MEDICAL_CLEARANCE',
    fileName: 'gamca_medical_fit_mercer.html',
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

  // Sarah Mendoza (app-2)
  {
    id: 'doc-2-photo',
    applicantId: 'app-2',
    documentType: 'PROFILE_PHOTO',
    fileName: 'sarah_mendoza_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 221000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:30:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_nurse_1796037621263.jpg',
  },
  {
    id: 'doc-2-video',
    applicantId: 'app-2',
    documentType: 'INTRO_VIDEO',
    fileName: 'sarah_mendoza_icu_intro.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1740000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:35:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-12T10:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_nurse.mp4',
  },
  {
    id: 'doc-2-cv',
    applicantId: 'app-2',
    documentType: 'CV',
    fileName: 'Sarah_Mendoza_RN_ICU_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 15800,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-12T08:25:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-2',
  },
  {
    id: 'doc-2-passport',
    applicantId: 'app-2',
    documentType: 'PASSPORT',
    fileName: 'sarah_passport.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 280000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    expiryDate: daysFromNowIso(480),
    uploadedAt: '2026-11-12T08:28:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-12T10:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_nurse_1796037621263.jpg',
  },

  // Andre Jansen (app-3) - Passport expiring in 42 days (Amber alert!)
  {
    id: 'doc-3-photo',
    applicantId: 'app-3',
    documentType: 'PROFILE_PHOTO',
    fileName: 'andre_jansen_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 254000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-14T10:15:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:00:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_electrician_1796037621808.jpg',
  },
  {
    id: 'doc-3-video',
    applicantId: 'app-3',
    documentType: 'INTRO_VIDEO',
    fileName: 'andre_jansen_hvac_plc_demo.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1920000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-14T10:20:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-14T12:05:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_electrician.mp4',
  },
  {
    id: 'doc-3-cv',
    applicantId: 'app-3',
    documentType: 'CV',
    fileName: 'Andre_Jansen_HVAC_MEP_CV.html',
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
    fileName: 'andre_passport_expiring.jpg',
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
    storageRef: 'candidate_electrician_1796037621808.jpg',
  },

  // Elena Navarro (app-4) - Currently HELD by NordWerk GmbH
  {
    id: 'doc-4-photo',
    applicantId: 'app-4',
    documentType: 'PROFILE_PHOTO',
    fileName: 'elena_navarro_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 230000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-15T09:00:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-15T11:30:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_chef_1796037622622.jpg',
  },
  {
    id: 'doc-4-video',
    applicantId: 'app-4',
    documentType: 'INTRO_VIDEO',
    fileName: 'elena_navarro_culinary_intro.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1680000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-15T09:10:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-15T11:35:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_chef.mp4',
  },
  {
    id: 'doc-4-cv',
    applicantId: 'app-4',
    documentType: 'CV',
    fileName: 'Elena_Navarro_Sous_Chef_CV.html',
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

  // Marcus Cole (app-5) - Heavy Vehicle Driver, Passport expired 12 days ago (Red alert!)
  {
    id: 'doc-5-photo',
    applicantId: 'app-5',
    documentType: 'PROFILE_PHOTO',
    fileName: 'marcus_cole_portrait.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 261000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:00:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-16T13:15:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_driver_1796037622772.jpg',
  },
  {
    id: 'doc-5-video',
    applicantId: 'app-5',
    documentType: 'INTRO_VIDEO',
    fileName: 'marcus_cole_fleet_inspection.mp4',
    mimeType: 'video/mp4',
    fileSizeBytes: 1790000,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:05:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-16T13:20:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_VIDEO',
    storageRef: 'intro_driver.mp4',
  },
  {
    id: 'doc-5-cv',
    applicantId: 'app-5',
    documentType: 'CV',
    fileName: 'Marcus_Cole_CE_Driver_CV.html',
    mimeType: 'text/html',
    fileSizeBytes: 11900,
    verificationStatus: 'VERIFIED',
    approvedForPartnerView: true,
    uploadedAt: '2026-11-16T11:02:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-16T13:15:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'GENERATED_CV',
    storageRef: 'app-5',
  },
  {
    id: 'doc-5-passport',
    applicantId: 'app-5',
    documentType: 'PASSPORT',
    fileName: 'marcus_passport_scan.jpg',
    mimeType: 'image/jpeg',
    fileSizeBytes: 245000,
    verificationStatus: 'REJECTED',
    rejectionReason: 'Passport expired 12 days ago. Awaiting renewed booklet scan.',
    approvedForPartnerView: false,
    expiryDate: daysFromNowIso(-12),
    uploadedAt: '2026-11-16T11:08:00Z',
    uploadedBy: 'Daniel Okafor',
    verifiedAt: '2026-11-16T13:22:00Z',
    verifiedBy: 'Claire Vance',
    storageKind: 'SEED_IMAGE',
    storageRef: 'candidate_driver_1796037622772.jpg',
  },

  // Tariq Al-Mansoor (app-6) - PICKED by NordWerk GmbH
  {
    id: 'doc-6-cv',
    applicantId: 'app-6',
    documentType: 'CV',
    fileName: 'Tariq_AlMansoor_CNC_CV.html',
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
    actorName: 'Henrik Weber (NordWerk Industrial GmbH)',
    actorRole: 'PARTNER_AGENCY',
    action: 'Exclusive 24h Hold Placed',
    details: 'Candidate reserved exclusively for Munich hospitality & facility intake review.',
    stageFrom: 'READY_FOR_PARTNER',
    stageTo: 'HELD',
  },
  {
    id: 'evt-2',
    applicantId: 'app-6',
    timestamp: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    actorName: 'Henrik Weber (NordWerk Industrial GmbH)',
    actorRole: 'PARTNER_AGENCY',
    action: 'Selection Confirmed',
    details: 'Partner confirmed selection and requested embassy visa packet.',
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
    details: 'CV, Intro Video, and Medical Clearance verified and approved for partner view.',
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
    referenceCode: 'APP-2026-0412',
    fullName: 'Liam Mercer',
    age: 32,
    gender: 'MALE',
    nationality: 'Ireland',
    email: 'liam.mercer@example.org',
    phone: '+353 87 412 8891',
    jobCategory: 'Industrial & Welding',
    jobTitle: 'Certified 6G TIG & Orbital Pipe Welder',
    experienceYears: 8,
    educationLevel: 'Technical Vocational Diploma',
    skills: ['6G TIG Welding', 'Orbital Pipe Fitting', 'Stainless Steel Fabrication', 'ISO 9606-1', 'Blueprint Reading'],
    languages: [
      { language: 'English', proficiency: 'NATIVE' },
      { language: 'German', proficiency: 'BASIC' },
    ],
    preferredCountries: ['Germany', 'Netherlands'],
    expectedSalaryUsd: 3100,
    passportNumber: 'IE9482019',
    passportExpiryDate: daysFromNowIso(620),
    visaExpiryDate: null,
    bio: 'Eight years of heavy petrochemical and pharmaceutical stainless pipe welding experience across EU fabrication yards. Holds valid EN ISO 9606-1 6G certification with zero radiographic reject rate over the last 36 months.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-1-photo',
    videoDocumentId: 'doc-1-video',
    cvDocumentId: 'doc-1-cv',
    hasVideo: true,
    documentsVerifiedCount: 5,
    documentsTotalCount: 5,
    createdAt: '2026-11-10T09:00:00Z',
    updatedAt: '2026-11-11T16:15:00Z',
  },
  {
    id: 'app-2',
    referenceCode: 'APP-2026-0415',
    fullName: 'Sarah Mendoza',
    age: 28,
    gender: 'FEMALE',
    nationality: 'Philippines',
    email: 'sarah.mendoza@example.org',
    phone: '+63 917 554 2201',
    jobCategory: 'Healthcare',
    jobTitle: 'Registered ICU & Critical Care Nurse',
    experienceYears: 6,
    educationLevel: 'Bachelor of Science in Nursing',
    skills: ['ICU Ventilator Management', 'ACLS & BLS', 'Post-Op Triage', 'EMR Charting', 'IV Cannulation'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
      { language: 'Arabic', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['UAE', 'Qatar', 'Germany'],
    expectedSalaryUsd: 3400,
    passportNumber: 'P7834120B',
    passportExpiryDate: daysFromNowIso(480),
    visaExpiryDate: null,
    bio: 'BSN-qualified critical care nurse with six years in tertiary surgical ICU units. Experienced in hemodynamic monitoring, trauma stabilization, and international JCI-accredited hospital protocols.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-2-photo',
    videoDocumentId: 'doc-2-video',
    cvDocumentId: 'doc-2-cv',
    hasVideo: true,
    documentsVerifiedCount: 4,
    documentsTotalCount: 4,
    createdAt: '2026-11-12T08:00:00Z',
    updatedAt: '2026-11-12T10:05:00Z',
  },
  {
    id: 'app-3',
    referenceCode: 'APP-2026-0419',
    fullName: 'Andre Jansen',
    age: 35,
    gender: 'MALE',
    nationality: 'South Africa',
    email: 'andre.jansen@example.org',
    phone: '+27 82 619 3340',
    jobCategory: 'Electrical & HVAC',
    jobTitle: 'Commercial HVAC & PLC Controls Technician',
    experienceYears: 10,
    educationLevel: 'Technical Vocational Diploma',
    skills: ['Chiller Plant Maintenance', 'Siemens BMS / PLC', 'HV Switchgear', 'VRF Systems', 'LOTO Safety'],
    languages: [
      { language: 'English', proficiency: 'NATIVE' },
      { language: 'German', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['Germany', 'Netherlands', 'Singapore'],
    expectedSalaryUsd: 2950,
    passportNumber: 'A08421943',
    passportExpiryDate: daysFromNowIso(42),
    visaExpiryDate: daysFromNowIso(25),
    bio: 'Ten years commissioning and maintaining industrial chillers, cleanroom HVAC air handling units, and Siemens building automation controllers for commercial logistics centers.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-3-photo',
    videoDocumentId: 'doc-3-video',
    cvDocumentId: 'doc-3-cv',
    hasVideo: true,
    documentsVerifiedCount: 4,
    documentsTotalCount: 4,
    createdAt: '2026-11-14T10:00:00Z',
    updatedAt: '2026-11-14T12:05:00Z',
  },
  {
    id: 'app-4',
    referenceCode: 'APP-2026-0421',
    fullName: 'Elena Navarro',
    age: 30,
    gender: 'FEMALE',
    nationality: 'Spain',
    email: 'elena.navarro@example.org',
    phone: '+34 612 889 104',
    jobCategory: 'Hospitality & Culinary',
    jobTitle: 'Executive Sous Chef — Banquet & Hotel Operations',
    experienceYears: 7,
    educationLevel: 'Bachelor in Culinary Arts',
    skills: ['High-Volume Banqueting', 'HACCP Compliance', 'Menu Costing', 'Brigade Leadership', 'Dietary Planning'],
    languages: [
      { language: 'English', proficiency: 'FLUENT' },
      { language: 'German', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['Germany', 'UAE', 'Singapore'],
    expectedSalaryUsd: 2700,
    passportNumber: 'ES5521098',
    passportExpiryDate: daysFromNowIso(540),
    visaExpiryDate: null,
    bio: 'Seven years leading multi-outlet hotel kitchen brigades for 400+ cover banquet operations with strict HACCP food-safety auditing and zero-waste inventory scheduling.',
    placementStatus: 'HELD',
    heldByAgencyId: 'ag-nordwerk',
    heldByAgencyName: 'NordWerk Industrial GmbH',
    holdExpiresAt: hoursFromNowIso(21.5),
    partnerPickStage: 'HELD',
    photoDocumentId: 'doc-4-photo',
    videoDocumentId: 'doc-4-video',
    cvDocumentId: 'doc-4-cv',
    hasVideo: true,
    documentsVerifiedCount: 3,
    documentsTotalCount: 3,
    createdAt: '2026-11-15T09:00:00Z',
    updatedAt: '2026-11-29T18:00:00Z',
  },
  {
    id: 'app-5',
    referenceCode: 'APP-2026-0426',
    fullName: 'Marcus Cole',
    age: 38,
    gender: 'MALE',
    nationality: 'Poland',
    email: 'marcus.cole@example.org',
    phone: '+48 601 442 710',
    jobCategory: 'Logistics & Transport',
    jobTitle: 'Class C+E Heavy Articulated Fleet Driver (ADR)',
    experienceYears: 12,
    educationLevel: 'Secondary Certificate',
    skills: ['Class C+E Articulated', 'ADR Hazmat Certified', 'Digital Tachograph', 'Cold-Chain Freight', 'Load Securement'],
    languages: [
      { language: 'English', proficiency: 'CONVERSATIONAL' },
      { language: 'German', proficiency: 'CONVERSATIONAL' },
    ],
    preferredCountries: ['Germany', 'Netherlands'],
    expectedSalaryUsd: 2650,
    passportNumber: 'PL7741290',
    passportExpiryDate: daysFromNowIso(-12),
    visaExpiryDate: null,
    bio: 'Twelve years operating articulated refrigerated and ADR-regulated freight corridors across Central and Western Europe with clean safety and tachograph compliance records.',
    placementStatus: 'READY_FOR_PARTNER',
    photoDocumentId: 'doc-5-photo',
    videoDocumentId: 'doc-5-video',
    cvDocumentId: 'doc-5-cv',
    hasVideo: true,
    documentsVerifiedCount: 3,
    documentsTotalCount: 4,
    createdAt: '2026-11-16T11:00:00Z',
    updatedAt: '2026-11-16T13:22:00Z',
  },
  {
    id: 'app-6',
    referenceCode: 'APP-2026-0430',
    fullName: 'Tariq Al-Mansoor',
    age: 34,
    gender: 'MALE',
    nationality: 'Jordan',
    email: 'tariq.mansoor@example.org',
    phone: '+962 79 512 9044',
    jobCategory: 'Industrial & Welding',
    jobTitle: '5-Axis CNC Machinist & Tooling Programmer',
    experienceYears: 9,
    educationLevel: 'Technical Vocational Diploma',
    skills: ['5-Axis CNC Milling', 'Fanuc & Heidenhain', 'Mastercam CAD/CAM', 'CMM Inspection', 'GD&T Tolerances'],
    languages: [
      { language: 'Arabic', proficiency: 'NATIVE' },
      { language: 'English', proficiency: 'FLUENT' },
    ],
    preferredCountries: ['Germany', 'UAE'],
    expectedSalaryUsd: 2900,
    passportNumber: 'JO4490123',
    passportExpiryDate: daysFromNowIso(18),
    visaExpiryDate: null,
    bio: 'Nine years programming and operating 5-axis CNC machining centers for precision aerospace and automotive tooling components within +/- 0.005 mm tolerances.',
    placementStatus: 'PICKED',
    pickedByAgencyId: 'ag-nordwerk',
    pickedByAgencyName: 'NordWerk Industrial GmbH',
    partnerPickStage: 'PICKED',
    photoDocumentId: null,
    videoDocumentId: null,
    cvDocumentId: 'doc-6-cv',
    hasVideo: false,
    documentsVerifiedCount: 1,
    documentsTotalCount: 1,
    createdAt: '2026-11-05T09:00:00Z',
    updatedAt: '2026-11-28T14:30:00Z',
  },
];

const PARTNER_PICKS: PartnerPickRecord[] = [
  {
    pickId: 'pick-101',
    applicant: APPLICANTS[3], // Elena Navarro (HELD)
    stage: 'HELD',
    pickedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    holdExpiresAt: APPLICANTS[3].holdExpiresAt,
    notes: 'Shortlisted for Munich hotel brigade Q1 intake',
  },
  {
    pickId: 'pick-102',
    applicant: APPLICANTS[5], // Tariq Al-Mansoor (PICKED)
    stage: 'PICKED',
    pickedAt: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    notes: 'Confirmed for Stuttgart CNC tooling plant',
  },
];

// ============================================================================
// Helper Functions
// ============================================================================
function getApplicantSummaryWithCounts(app: Applicant): Applicant {
  const docs = DOCUMENTS.filter((d) => d.applicantId === app.id);
  const verifiedCount = docs.filter((d) => d.verificationStatus === 'VERIFIED').length;
  return {
    ...app,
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
    .header { border-bottom: 2px solid #0369a1; padding-bottom: 16px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 22px; }
    .role { color: #0369a1; font-weight: 600; font-size: 14px; margin-top: 4px; }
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
  <p>Preferred Countries: ${safe(app.preferredCountries.join(', '))} · Expected Compensation: $${app.expectedSalaryUsd.toLocaleString()} USD/month</p>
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
  req.authUser = payload;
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

  app.use(express.json({ limit: '2mb' }));

  // --- Auth Endpoints ---
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ status: 400, code: 'BAD_REQUEST', message: 'Email and password required' });
      return;
    }

    const found = USERS.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (!found || !verifyPassword(password, found.passwordSalt, found.passwordHash)) {
      res.status(401).json({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' });
      return;
    }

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

    const accessToken = signJwt(
      {
        sub: payload.sub,
        email: payload.email,
        fullName: payload.fullName,
        role: payload.role,
        agencyId: payload.agencyId,
        agencyName: payload.agencyName,
        type: 'access',
      },
      900,
    );

    res.json({
      accessToken,
      expiresInSeconds: 900,
      user: {
        id: payload.sub,
        email: payload.email,
        fullName: payload.fullName,
        role: payload.role,
        agencyId: payload.agencyId,
        agencyName: payload.agencyName,
      },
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
        referenceCode: `APP-2026-${Math.floor(500 + Math.random() * 499)}`,
        fullName: body.fullName || 'Unnamed Applicant',
        age: Number(body.age) || 28,
        gender: body.gender || 'MALE',
        nationality: body.nationality || 'Philippines',
        email: body.email || 'applicant@example.org',
        phone: body.phone || '+1 000 000 0000',
        jobCategory: body.jobCategory || 'Industrial & Welding',
        jobTitle: body.jobTitle || 'Technician',
        experienceYears: Number(body.experienceYears) || 2,
        educationLevel: body.educationLevel || 'Vocational Diploma',
        skills: Array.isArray(body.skills) ? body.skills : [],
        languages: [{ language: 'English', proficiency: 'CONVERSATIONAL' }],
        preferredCountries: Array.isArray(body.preferredCountries) ? body.preferredCountries : ['Germany'],
        expectedSalaryUsd: Number(body.expectedSalaryUsd) || 2200,
        passportNumber: body.passportNumber || 'PENDING',
        passportExpiryDate: body.passportExpiryDate || daysFromNowIso(365),
        visaExpiryDate: null,
        bio: body.bio || '',
        placementStatus: 'REGISTERED',
        hasVideo: false,
        documentsVerifiedCount: 0,
        documentsTotalCount: 0,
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
        id: APPLICANTS[idx].id,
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
        storageKind: 'UPLOADED_FILE',
        storageRef: path.basename(storageKey),
      };

      DOCUMENTS.unshift(newDoc);
      if (documentType === 'PROFILE_PHOTO') applicant.photoDocumentId = docId;
      if (documentType === 'INTRO_VIDEO') {
        applicant.videoDocumentId = docId;
        applicant.hasVideo = true;
      }
      if (documentType === 'CV') applicant.cvDocumentId = docId;

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: applicant.id,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: `Uploaded ${String(documentType).replace(/_/g, ' ')}`,
        details: `Uploaded ${fileName} via presigned storage URL.`,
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

      AUDIT_EVENTS.unshift({
        id: `evt-${Date.now()}`,
        applicantId: doc.applicantId,
        timestamp: new Date().toISOString(),
        actorName: req.authUser!.fullName,
        actorRole: req.authUser!.role,
        action: `Document ${verificationStatus === 'VERIFIED' ? 'Verified' : 'Rejected'}`,
        details: `${doc.fileName}${doc.rejectionReason ? ` — ${doc.rejectionReason}` : ''}`,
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
      const { storageKind: _k, storageRef: _r, ...publicDoc } = doc;
      res.json(publicDoc);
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
        jobCategory: String(req.body.jobCategory || 'General'),
        targetCountry: String(req.body.targetCountry || 'Germany'),
        openQuota: Number(req.body.openQuota) || 5,
        filledCount: 0,
        salaryBandUsd: String(req.body.salaryBandUsd || '$2,200 - $2,800'),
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
      agency.status = req.body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
      res.json(agency);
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

      const agencyId = req.authUser!.agencyId || 'ag-nordwerk';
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

      res.json({ released: true });
    },
  );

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
    console.log(`Meridian Mobility server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failure:', err);
  process.exit(1);
});
