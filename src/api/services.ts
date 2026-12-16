import axios from 'axios';
import { apiClient, getAccessToken, resolveApiUrl } from './client';
import type {
  Applicant,
  ApplicantDocument,
  ApplicantFilterParams,
  AuthResponse,
  CompleteUploadRequest,
  CreatePartnerAgencyRequest,
  CreateUserRequest,
  DashboardSummary,
  DocumentType,
  LoginRequest,
  NotificationFeedResponse,
  PagedResponse,
  ParsedCvData,
  ParsedTravelDocumentData,
  PartnerAgency,
  PartnerAgencyStatus,
  PartnerCandidateFilterParams,
  PartnerDemandQuota,
  PartnerPickRecord,
  PlacementStatus,
  PresignedUploadRequest,
  PresignedUploadResponse,
  PresignedUrlResponse,
  RegisterPartnerRequest,
  SystemUser,
  UpdatePartnerAgencyRequest,
  UpdateUserRequest,
  VerificationStatus,
} from '../types';

export const authApi = {
  login: async (payload: LoginRequest): Promise<AuthResponse> => {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/login', payload);
    return data;
  },
  register: async (payload: RegisterPartnerRequest): Promise<AuthResponse> => {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/register', payload);
    return data;
  },
  refresh: async (): Promise<AuthResponse> => {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/refresh');
    return data;
  },
  logout: async (): Promise<void> => {
    await apiClient.post('/api/auth/logout');
  },
};

export const dashboardApi = {
  getSummary: async (): Promise<DashboardSummary> => {
    const { data } = await apiClient.get<DashboardSummary>('/api/dashboard/summary');
    return data;
  },
};

export const applicantsApi = {
  list: async (params: ApplicantFilterParams): Promise<PagedResponse<Applicant>> => {
    const { data } = await apiClient.get<PagedResponse<Applicant>>('/api/applicants', { params });
    return data;
  },
  getById: async (id: string): Promise<Applicant> => {
    const { data } = await apiClient.get<Applicant>(`/api/applicants/${id}`);
    return data;
  },
  updateProfile: async (id: string, payload: Partial<Applicant>): Promise<Applicant> => {
    const { data } = await apiClient.patch<Applicant>(`/api/applicants/${id}`, payload);
    return data;
  },
  updateStatus: async (id: string, placementStatus: PlacementStatus, note?: string): Promise<Applicant> => {
    const { data } = await apiClient.patch<Applicant>(`/api/applicants/${id}/status`, {
      placementStatus,
      note,
    });
    return data;
  },
  create: async (payload: {
    referenceCode?: string;
    fullName: string;
    age: number;
    gender: 'MALE' | 'FEMALE' | 'OTHER';
    nationality: string;
    email?: string;
    phone: string;
    religion?: string;
    dateOfBirth?: string;
    placeOfBirth?: string;
    address?: string;
    maritalStatus?: string;
    childrenCount?: number;
    heightCm?: number;
    weightKg?: number;
    contractPeriod?: string;
    monthlySalary: string;
    jobCategory: string;
    jobTitle: string;
    experienceYears: number;
    educationLevel: string;
    skills: string[];
    languages?: { language: string; proficiency: 'BASIC' | 'CONVERSATIONAL' | 'FLUENT' | 'NATIVE' }[];
    preferredCountries: string[];
    passportNumber: string;
    passportIssueDate?: string;
    passportPlaceOfIssue?: string;
    passportExpiryDate: string;
    bio: string;
  }): Promise<Applicant> => {
    const { data } = await apiClient.post<Applicant>('/api/applicants', payload);
    return data;
  },
  parseCv: async (payload: {
    fileName: string;
    mimeType: string;
    dataBase64: string;
  }): Promise<ParsedCvData> => {
    const { data } = await apiClient.post<ParsedCvData>('/api/applicants/parse-cv', payload);
    return data;
  },
  parseCvFromFile: async (file: File): Promise<ParsedCvData> => {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const dataBase64 = btoa(binary);
    const mimeType =
      file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    return applicantsApi.parseCv({
      fileName: file.name,
      mimeType,
      dataBase64,
    });
  },
  parseStoredDocumentCv: async (documentId: string): Promise<ParsedCvData> => {
    const { data } = await apiClient.post<ParsedCvData>(`/api/documents/${documentId}/parse-cv`);
    return data;
  },
  getPublicSummary: async (id: string): Promise<Applicant> => {
    return apiClient.get(`/api/public/applicants/${id}`).then((res) => res.data);
  },
};

export const documentsApi = {
  requestPresignedUpload: async (payload: PresignedUploadRequest): Promise<PresignedUploadResponse> => {
    const { data } = await apiClient.post<PresignedUploadResponse>('/api/documents/presigned-upload', payload);
    return data;
  },
  uploadFileToPresignedUrl: async (
    uploadUrl: string,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<void> => {
    const token = getAccessToken();
    await axios.put(resolveApiUrl(uploadUrl), file, {
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      onUploadProgress: (evt) => {
        if (evt.total) {
          const pct = Math.min(100, Math.round((evt.loaded * 100) / evt.total));
          onProgress(pct);
        }
      },
    });
  },
  completeUpload: async (payload: CompleteUploadRequest): Promise<ApplicantDocument> => {
    const { data } = await apiClient.post<ApplicantDocument>(
      `/api/applicants/${payload.applicantId}/documents/complete`,
      payload,
    );
    return data;
  },
  getPresignedViewUrl: async (
    documentId: string,
    options?: { ttlSeconds?: number },
  ): Promise<PresignedUrlResponse> => {
    const { data } = await apiClient.get<PresignedUrlResponse>(`/api/documents/${documentId}/presigned-url`, {
      params: options,
    });
    return { ...data, url: resolveApiUrl(data.url) };
  },
  verifyDocument: async (
    documentId: string,
    payload: {
      verificationStatus: VerificationStatus;
      rejectionReason?: string;
      approvedForPartnerView?: boolean;
    },
  ): Promise<ApplicantDocument> => {
    const { data } = await apiClient.patch<ApplicantDocument>(`/api/documents/${documentId}/verify`, payload);
    return data;
  },
  togglePartnerVisibility: async (
    documentId: string,
    approvedForPartnerView: boolean,
  ): Promise<ApplicantDocument> => {
    const { data } = await apiClient.patch<ApplicantDocument>(`/api/documents/${documentId}/partner-visibility`, {
      approvedForPartnerView,
    });
    return data;
  },
  uploadDocumentFlow: async (params: {
    applicantId: string;
    documentType: DocumentType;
    file: File;
    expiryDate?: string;
    approvedForPartnerView?: boolean;
    onProgress: (percent: number) => void;
  }): Promise<ApplicantDocument> => {
    const presigned = await documentsApi.requestPresignedUpload({
      applicantId: params.applicantId,
      documentType: params.documentType,
      fileName: params.file.name,
      mimeType: params.file.type || 'application/octet-stream',
      fileSizeBytes: params.file.size,
    });
    await documentsApi.uploadFileToPresignedUrl(presigned.uploadUrl, params.file, params.onProgress);
    return documentsApi.completeUpload({
      applicantId: params.applicantId,
      documentType: params.documentType,
      fileName: params.file.name,
      mimeType: params.file.type || 'application/octet-stream',
      fileSizeBytes: params.file.size,
      storageKey: presigned.storageKey,
      expiryDate: params.expiryDate || null,
      approvedForPartnerView: params.approvedForPartnerView ?? false,
    });
  },
  parseTravelDocExpiry: async (payload: {
    documentType: DocumentType;
    fileName: string;
    mimeType: string;
    dataBase64: string;
  }): Promise<ParsedTravelDocumentData> => {
    const { data } = await apiClient.post<ParsedTravelDocumentData>(
      '/api/documents/parse-expiry',
      payload,
    );
    return data;
  },
  parseExpiryFromFile: async (
    file: File,
    documentType: DocumentType,
  ): Promise<ParsedTravelDocumentData> => {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const dataBase64 = btoa(binary);
    const mimeType =
      file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    return documentsApi.parseTravelDocExpiry({
      documentType,
      fileName: file.name,
      mimeType,
      dataBase64,
    });
  },
  parseStoredDocumentExpiry: async (
    documentId: string,
  ): Promise<{ document: ApplicantDocument; extracted: ParsedTravelDocumentData }> => {
    const { data } = await apiClient.post<{
      document: ApplicantDocument;
      extracted: ParsedTravelDocumentData;
    }>(`/api/documents/${documentId}/parse-expiry`);
    return data;
  },
};

export const agenciesApi = {
  list: async (): Promise<PartnerAgency[]> => {
    const { data } = await apiClient.get<PartnerAgency[]>('/api/agencies');
    return data;
  },
  create: async (
    payload: CreatePartnerAgencyRequest,
  ): Promise<{ agency: PartnerAgency; createdUser?: SystemUser }> => {
    const { data } = await apiClient.post<{ agency: PartnerAgency; createdUser?: SystemUser }>(
      '/api/agencies',
      payload,
    );
    return data;
  },
  update: async (agencyId: string, payload: UpdatePartnerAgencyRequest): Promise<PartnerAgency> => {
    const { data } = await apiClient.patch<PartnerAgency>(`/api/agencies/${agencyId}`, payload);
    return data;
  },
  createQuota: async (
    agencyId: string,
    payload: Omit<PartnerDemandQuota, 'id' | 'agencyId' | 'filledCount'>,
  ): Promise<PartnerDemandQuota> => {
    const { data } = await apiClient.post<PartnerDemandQuota>(`/api/agencies/${agencyId}/quotas`, payload);
    return data;
  },
  toggleAgencyStatus: async (agencyId: string, status: PartnerAgencyStatus): Promise<PartnerAgency> => {
    const { data } = await apiClient.patch<PartnerAgency>(`/api/agencies/${agencyId}/status`, { status });
    return data;
  },
};

export const usersApi = {
  list: async (params?: { search?: string; role?: string; status?: string }): Promise<SystemUser[]> => {
    const { data } = await apiClient.get<SystemUser[]>('/api/users', { params });
    return data;
  },
  create: async (payload: CreateUserRequest): Promise<SystemUser> => {
    const { data } = await apiClient.post<SystemUser>('/api/users', payload);
    return data;
  },
  update: async (id: string, payload: UpdateUserRequest): Promise<SystemUser> => {
    const { data } = await apiClient.patch<SystemUser>(`/api/users/${id}`, payload);
    return data;
  },
  resetPassword: async (id: string, password: string): Promise<{ ok: boolean }> => {
    const { data } = await apiClient.patch<{ ok: boolean }>(`/api/users/${id}/password`, { password });
    return data;
  },
  remove: async (id: string): Promise<{ deleted: boolean }> => {
    const { data } = await apiClient.delete<{ deleted: boolean }>(`/api/users/${id}`);
    return data;
  },
};

export const partnerApi = {
  listAvailablePool: async (params: PartnerCandidateFilterParams): Promise<Applicant[]> => {
    const { data } = await apiClient.get<Applicant[]>('/api/partner/candidates', { params });
    return data;
  },
  getCandidateById: async (id: string): Promise<Applicant> => {
    const { data } = await apiClient.get<Applicant>(`/api/partner/candidates/${id}`);
    return data;
  },
  pickOrHoldCandidate: async (
    id: string,
    payload: { mode: 'HOLD' | 'PICK'; simulateConflict?: boolean; notes?: string },
  ): Promise<PartnerPickRecord> => {
    const { data } = await apiClient.post<PartnerPickRecord>(`/api/partner/candidates/${id}/pick`, payload);
    return data;
  },
  listMyPicks: async (): Promise<PartnerPickRecord[]> => {
    const { data } = await apiClient.get<PartnerPickRecord[]>('/api/partner/my-picks');
    return data;
  },
  confirmPick: async (applicantId: string): Promise<PartnerPickRecord> => {
    const { data } = await apiClient.post<PartnerPickRecord>(`/api/partner/my-picks/${applicantId}/confirm`);
    return data;
  },
  requestInterview: async (
    applicantId: string,
    payload: { interviewSlot: string; notes: string },
  ): Promise<PartnerPickRecord> => {
    const { data } = await apiClient.post<PartnerPickRecord>(
      `/api/partner/my-picks/${applicantId}/interview`,
      payload,
    );
    return data;
  },
  releaseHold: async (applicantId: string, reason?: string): Promise<{ released: boolean }> => {
    const { data } = await apiClient.post<{ released: boolean }>(
      `/api/partner/my-picks/${applicantId}/release`,
      { reason },
    );
    return data;
  },
};

export const notificationsApi = {
  list: async (): Promise<NotificationFeedResponse> => {
    const { data } = await apiClient.get<NotificationFeedResponse>('/api/notifications');
    return data;
  },
  markRead: async (id: string): Promise<{ unreadCount: number }> => {
    const { data } = await apiClient.patch<{ unreadCount: number }>(`/api/notifications/${id}/read`);
    return data;
  },
  markAllRead: async (): Promise<{ unreadCount: number }> => {
    const { data } = await apiClient.post<{ unreadCount: number }>('/api/notifications/read-all');
    return data;
  },
};
