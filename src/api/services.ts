import axios from 'axios';
import { apiClient, getAccessToken } from './client';
import type {
  Applicant,
  ApplicantDocument,
  ApplicantFilterParams,
  AuthResponse,
  CompleteUploadRequest,
  DashboardSummary,
  DocumentType,
  LoginRequest,
  PagedResponse,
  PartnerAgency,
  PartnerCandidateFilterParams,
  PartnerDemandQuota,
  PartnerPickRecord,
  PlacementStatus,
  PresignedUploadRequest,
  PresignedUploadResponse,
  PresignedUrlResponse,
  VerificationStatus,
} from '../types';

export const authApi = {
  login: async (payload: LoginRequest): Promise<AuthResponse> => {
    const { data } = await apiClient.post<AuthResponse>('/api/auth/login', payload);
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
    preferredCountries: string[];
    expectedSalaryUsd: number;
    passportNumber: string;
    passportExpiryDate: string;
    bio: string;
  }): Promise<Applicant> => {
    const { data } = await apiClient.post<Applicant>('/api/applicants', payload);
    return data;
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
    await axios.put(uploadUrl, file, {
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
    return data;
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
};

export const agenciesApi = {
  list: async (): Promise<PartnerAgency[]> => {
    const { data } = await apiClient.get<PartnerAgency[]>('/api/agencies');
    return data;
  },
  createQuota: async (
    agencyId: string,
    payload: Omit<PartnerDemandQuota, 'id' | 'agencyId' | 'filledCount'>,
  ): Promise<PartnerDemandQuota> => {
    const { data } = await apiClient.post<PartnerDemandQuota>(`/api/agencies/${agencyId}/quotas`, payload);
    return data;
  },
  toggleAgencyStatus: async (agencyId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<PartnerAgency> => {
    const { data } = await apiClient.patch<PartnerAgency>(`/api/agencies/${agencyId}/status`, { status });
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
