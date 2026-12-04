export type UserRole = 'ADMIN' | 'STAFF' | 'PARTNER_AGENCY';

export type PlacementStatus =
  | 'REGISTERED'
  | 'DOCS_PENDING'
  | 'READY_FOR_PARTNER'
  | 'HELD'
  | 'PICKED'
  | 'VISA_PROCESSING'
  | 'DEPLOYED'
  | 'REJECTED';

export type DocumentType =
  | 'CV'
  | 'PASSPORT'
  | 'VISA'
  | 'MEDICAL_CLEARANCE'
  | 'PROFILE_PHOTO'
  | 'INTRO_VIDEO';

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export type PartnerPickStage =
  | 'HELD'
  | 'PICKED'
  | 'INTERVIEW_REQUESTED'
  | 'VISA_PROCESSING'
  | 'DEPLOYED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  agencyId?: string;
  agencyName?: string;
  agencyLogoUrl?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: AuthUser;
}

export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface SystemUser extends AuthUser {
  status: UserStatus;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface RegisterPartnerRequest {
  fullName: string;
  email: string;
  password: string;
  agencyName: string;
  registrationNumber: string;
  country: string;
  contactPhone?: string;
  logoUrl?: string;
  allowedCountries: string[];
  allowedCategories: string[];
}

export interface CreatePartnerAgencyRequest {
  name: string;
  registrationNumber: string;
  country: string;
  contactPerson: string;
  contactEmail: string;
  contactPhone?: string;
  logoUrl?: string;
  allowedCountries: string[];
  allowedCategories: string[];
  initialUserPassword?: string;
}

export interface UpdatePartnerAgencyRequest {
  name?: string;
  country?: string;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  logoUrl?: string | null;
  allowedCountries?: string[];
  allowedCategories?: string[];
}

export interface CreateUserRequest {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  agencyId?: string;
}

export interface UpdateUserRequest {
  fullName?: string;
  role?: UserRole;
  agencyId?: string;
  status?: UserStatus;
}

export interface ApplicantDocument {
  id: string;
  applicantId: string;
  documentType: DocumentType;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  verificationStatus: VerificationStatus;
  rejectionReason?: string | null;
  approvedForPartnerView: boolean;
  expiryDate?: string | null;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByUserId?: string;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
}

export interface AuditEvent {
  id: string;
  applicantId: string;
  timestamp: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  details: string;
  stageFrom?: PlacementStatus | null;
  stageTo?: PlacementStatus | null;
}

export interface Applicant {
  id: string;
  referenceCode: string;
  fullName: string;
  age: number;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  nationality: string;
  email: string;
  phone: string;
  jobCategory: string;
  jobTitle: string;
  experienceYears: number;
  educationLevel: string;
  skills: string[];
  languages: { language: string; proficiency: 'BASIC' | 'CONVERSATIONAL' | 'FLUENT' | 'NATIVE' }[];
  preferredCountries: string[];
  monthlySalary: string;
  passportNumber: string;
  passportIssueDate?: string;
  passportPlaceOfIssue?: string;
  passportExpiryDate: string;
  visaExpiryDate?: string | null;
  religion?: string;
  dateOfBirth?: string;
  placeOfBirth?: string;
  address?: string;
  maritalStatus?: string;
  childrenCount?: number;
  heightCm?: number;
  weightKg?: number;
  contractPeriod?: string;
  bio: string;
  placementStatus: PlacementStatus;
  heldByAgencyId?: string | null;
  heldByAgencyName?: string | null;
  holdExpiresAt?: string | null;
  pickedByAgencyId?: string | null;
  pickedByAgencyName?: string | null;
  assignedAgencyLogoUrl?: string | null;
  partnerPickStage?: PartnerPickStage | null;
  interviewRequestedAt?: string | null;
  interviewNotes?: string | null;
  photoDocumentId?: string | null;
  videoDocumentId?: string | null;
  cvDocumentId?: string | null;
  hasVideo: boolean;
  documentsVerifiedCount: number;
  documentsTotalCount: number;
  createdByUserId?: string;
  createdByName?: string;
  cvUploadedByUserId?: string;
  cvUploadedByName?: string;
  managedByUserId?: string;
  managedByName?: string;
  createdAt: string;
  updatedAt: string;
  documents?: ApplicantDocument[];
  auditLog?: AuditEvent[];
}

export interface ParsedCvData {
  referenceCode?: string;
  fullName: string;
  age?: number;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  nationality?: string;
  religion?: string;
  dateOfBirth?: string;
  placeOfBirth?: string;
  address?: string;
  maritalStatus?: string;
  childrenCount?: number;
  heightCm?: number;
  weightKg?: number;
  phone?: string;
  email?: string;
  jobCategory: string;
  jobTitle: string;
  experienceYears: number;
  educationLevel: string;
  contractPeriod?: string;
  monthlySalary?: string;
  passportNumber?: string;
  passportIssueDate?: string;
  passportPlaceOfIssue?: string;
  passportExpiryDate?: string;
  skills: string[];
  languages: { language: string; proficiency: 'BASIC' | 'CONVERSATIONAL' | 'FLUENT' | 'NATIVE' }[];
  preferredCountries: string[];
  bio: string;
  photoBase64?: string;
  photoMimeType?: string;
  photoFileName?: string;
}

export interface ParsedTravelDocumentData {
  documentType: DocumentType;
  expiryDate?: string;
  issueDate?: string;
  documentNumber?: string;
  passportNumber?: string;
  holderName?: string;
  nationality?: string;
  issuingAuthority?: string;
  durationOfStay?: string;
  rawExpiryText?: string;
}

export interface PartnerDemandQuota {
  id: string;
  agencyId: string;
  jobCategory: string;
  targetCountry: string;
  openQuota: number;
  filledCount: number;
  salaryBand: string;
  deadlineDate: string;
}

export type PartnerAgencyStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED';

export interface PartnerAgency {
  id: string;
  name: string;
  registrationNumber: string;
  country: string;
  contactPerson: string;
  contactEmail: string;
  contactPhone?: string;
  logoUrl?: string;
  allowedCountries: string[];
  allowedCategories: string[];
  activeHoldsCount: number;
  confirmedPicksCount: number;
  deployedCount: number;
  status: PartnerAgencyStatus;
  registeredAt?: string;
  quotas: PartnerDemandQuota[];
}

export interface PartnerPickRecord {
  pickId: string;
  applicant: Applicant;
  stage: PartnerPickStage;
  pickedAt: string;
  holdExpiresAt?: string | null;
  interviewRequestedAt?: string | null;
  interviewSlot?: string | null;
  notes?: string | null;
}

export interface DashboardSummary {
  totalApplicants: number;
  readyForPartnerCount: number;
  heldOrPickedCount: number;
  deployedCount: number;
  expiringDocs30DaysCount: number;
  expiringDocs60DaysCount: number;
  recentActivity: AuditEvent[];
}

export interface PresignedUploadRequest {
  applicantId: string;
  documentType: DocumentType;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface PresignedUploadResponse {
  uploadUrl: string;
  storageKey: string;
  expiresInSeconds: number;
}

export interface CompleteUploadRequest {
  applicantId: string;
  documentType: DocumentType;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageKey: string;
  expiryDate?: string | null;
  approvedForPartnerView?: boolean;
}

export interface PresignedUrlResponse {
  documentId: string;
  url: string;
  mimeType: string;
  fileName: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export interface PagedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiErrorResponse {
  status: number;
  code: string;
  message: string;
  timestamp?: string;
}

export interface ApplicantFilterParams {
  search?: string;
  status?: PlacementStatus | '';
  jobCategory?: string;
  country?: string;
  language?: string;
  verificationState?: 'ALL' | 'FULLY_VERIFIED' | 'PENDING_DOCS' | 'HAS_REJECTED';
  expiringOnly?: boolean;
  managedBy?: string;
  page?: number;
  pageSize?: number;
}

export interface PartnerCandidateFilterParams {
  search?: string;
  jobCategory?: string;
  minAge?: number;
  maxAge?: number;
  minExperience?: number;
  language?: string;
  education?: string;
  hasVideo?: boolean;
}

export type NotificationType =
  | 'PARTNER_HOLD'
  | 'PARTNER_PICK'
  | 'INTERVIEW_REQUESTED'
  | 'HOLD_RELEASED'
  | 'DOCUMENT_UPLOADED'
  | 'DOCUMENT_VERIFIED'
  | 'DOCUMENT_REJECTED'
  | 'STATUS_CHANGED'
  | 'EXPIRY_ALERT'
  | 'PARTNER_REGISTERED';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  applicantId?: string | null;
  linkTo?: string | null;
  createdAt: string;
  isRead: boolean;
}

export interface NotificationFeedResponse {
  items: AppNotification[];
  unreadCount: number;
}
