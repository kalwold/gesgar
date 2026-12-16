import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import axios from 'axios';
import {
  CheckCircle2,
  QrCode,
  FileUp,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { applicantsApi, documentsApi, usersApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { ExpiryAlertInline, PlacementStatusTag } from '../../components/StatusIndicator';
import { TableRowSkeleton } from '../../components/Skeletons';
import { useToast } from '../../components/ToastContext';
import type { ApiErrorResponse, ParsedCvData, PlacementStatus } from '../../types';
import { ApplicantQrModal, type QrApplicantSummary } from '../../components/ApplicantQrModal';

const SAMPLE_GESGAR_CV_URL = '/assets/aistudio/S6090_ZEMZEM_JEILAN_MUKANNED_961d6509.pdf';

const STATUS_OPTIONS: Array<{ value: PlacementStatus | ''; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'REGISTERED', label: 'Registered' },
  { value: 'DOCS_PENDING', label: 'Docs Pending' },
  { value: 'READY_FOR_PARTNER', label: 'Ready for Partner' },
  { value: 'HELD', label: 'Held' },
  { value: 'PICKED', label: 'Picked' },
  { value: 'VISA_PROCESSING', label: 'Visa Processing' },
  { value: 'DEPLOYED', label: 'Deployed' },
  { value: 'REJECTED', label: 'Rejected' },
];

const optionalNumberField = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
  z.number().min(0).optional(),
);

const createApplicantSchema = z.object({
  referenceCode: z.string().optional(),
  fullName: z.string().min(2, 'Full name is required'),
  age: z.coerce.number().int().min(18, 'Minimum age is 18').max(65, 'Maximum age is 65'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  nationality: z.string().min(2, 'Nationality is required'),
  email: z.union([z.literal(''), z.string().email('Valid email required')]).optional(),
  phone: z.string().min(6, 'Phone number is required'),
  religion: z.string().optional(),
  dateOfBirth: z.string().optional(),
  placeOfBirth: z.string().optional(),
  address: z.string().optional(),
  maritalStatus: z.string().optional(),
  childrenCount: optionalNumberField,
  heightCm: optionalNumberField,
  weightKg: optionalNumberField,
  contractPeriod: z.string().optional(),
  monthlySalary: z.string().min(1, 'Monthly salary is required'),
  jobCategory: z.string().min(2, 'Job category is required'),
  jobTitle: z.string().min(2, 'Job title is required'),
  experienceYears: z.coerce.number().min(0).max(45),
  educationLevel: z.string().min(2, 'Education level required'),
  skillsText: z.string().min(2, 'Enter comma-separated skills'),
  countriesText: z.string().min(2, 'Enter comma-separated target countries'),
  passportNumber: z.string().min(5, 'Passport number required'),
  passportIssueDate: z.string().optional(),
  passportPlaceOfIssue: z.string().optional(),
  passportExpiryDate: z.string().min(8, 'Passport expiry date required'),
  bio: z.string().min(10, 'Brief professional summary required'),
});

type CreateApplicantValues = z.infer<typeof createApplicantSchema>;

export function ApplicantsDirectoryPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const cvInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PlacementStatus | ''>('');
  const [jobCategory, setJobCategory] = useState('');
  const [country, setCountry] = useState('');
  const [language, setLanguage] = useState('');
  const [verificationState, setVerificationState] = useState<
    'ALL' | 'FULLY_VERIFIED' | 'PENDING_DOCS' | 'HAS_REJECTED'
  >('ALL');
    const [qrApplicant, setQrApplicant] = useState<QrApplicantSummary | null>(null);
  const [expiringOnly, setExpiringOnly] = useState(searchParams.get('expiring') === 'true');
  const [managedBy, setManagedBy] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [isParsingCv, setIsParsingCv] = useState(false);
  const [isDraggingCv, setIsDraggingCv] = useState(false);
  const [cvParseError, setCvParseError] = useState<string | null>(null);
  const [pendingCvFile, setPendingCvFile] = useState<File | null>(null);
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [parsedSummary, setParsedSummary] = useState<string | null>(null);
  const [extractedLanguages, setExtractedLanguages] = useState<
    ParsedCvData['languages'] | undefined
  >(undefined);

  const { data: internalUsers } = useQuery({
    queryKey: ['users', 'cv-managers'],
    queryFn: () => usersApi.list(),
    enabled: isAdmin,
  });

  const cvManagerOptions = (internalUsers ?? []).filter(
    (u) => u.role === 'ADMIN' || u.role === 'STAFF',
  );

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      'applicants',
      {
        search,
        status,
        jobCategory,
        country,
        language,
        verificationState,
        expiringOnly,
        managedBy: isAdmin ? managedBy : '',
      },
    ],
    queryFn: () =>
      applicantsApi.list({
        search: search || undefined,
        status: status || undefined,
        jobCategory: jobCategory || undefined,
        country: country || undefined,
        language: language || undefined,
        verificationState,
        expiringOnly,
        managedBy: isAdmin && managedBy ? managedBy : undefined,
        page: 1,
        pageSize: 50,
      }),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateApplicantValues>({
    resolver: zodResolver(createApplicantSchema) as never,
    defaultValues: {
      gender: 'FEMALE',
      nationality: 'Ethiopia',
      jobCategory: 'Live-In Housemaid',
      educationLevel: 'Secondary Certificate',
      experienceYears: 2,
      monthlySalary: '1,000 SR',
    },
  });

  const applyParsedCvToForm = (parsed: ParsedCvData, file: File) => {
    console.log('Parsed CV data:', parsed);
    reset({
      referenceCode: parsed.referenceCode || '',
      fullName: parsed.fullName || '',
      age: parsed.age ?? 25,
      gender: parsed.gender || 'FEMALE',
      nationality: parsed.nationality || 'Ethiopia',
      email: parsed.email || '',
      phone: parsed.phone || '',
      religion: parsed.religion || '',
      dateOfBirth: parsed.dateOfBirth || '',
      placeOfBirth: parsed.placeOfBirth || '',
      address: parsed.address || '',
      maritalStatus: parsed.maritalStatus || '',
      childrenCount: parsed.childrenCount,
      heightCm: parsed.heightCm,
      weightKg: parsed.weightKg,
      contractPeriod: parsed.contractPeriod || '2 Years',
      monthlySalary: parsed.monthlySalary?.trim() || 'Negotiable',
      jobCategory: parsed.jobCategory || 'Live-In Housemaid',
      jobTitle: parsed.jobTitle || 'Live-In Housemaid',
      experienceYears: parsed.experienceYears ?? 0,
      educationLevel: parsed.educationLevel || 'Secondary Certificate',
      skillsText:
        parsed.skills && parsed.skills.length > 0 ? parsed.skills.join(', ') : 'Cleaning, Washing',
      countriesText:
        parsed.preferredCountries && parsed.preferredCountries.length > 0
          ? parsed.preferredCountries.join(', ')
          : 'Saudi Arabia, UAE',
      passportNumber: parsed.passportNumber || '',
      passportIssueDate: parsed.passportIssueDate || '',
      passportPlaceOfIssue: parsed.passportPlaceOfIssue || '',
      passportExpiryDate: parsed.passportExpiryDate ? parsed.passportExpiryDate.slice(0, 10) : '',
      bio: parsed.bio || '',
    });

    setExtractedLanguages(
      parsed.languages && parsed.languages.length > 0 ? parsed.languages : undefined,
    );
    setPendingCvFile(file);

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }

    let photoExtracted = false;
    if (parsed.photoBase64) {
      try {
        const binary = atob(parsed.photoBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const mime = parsed.photoMimeType || 'image/png';
        const photoFile = new File(
          [bytes],
          parsed.photoFileName || `${parsed.referenceCode || 'candidate'}_photo.png`,
          { type: mime },
        );
        setPendingPhotoFile(photoFile);
        setPhotoPreviewUrl(URL.createObjectURL(photoFile));
        photoExtracted = true;
      } catch {
        setPendingPhotoFile(null);
        setPhotoPreviewUrl(null);
      }
    } else {
      setPendingPhotoFile(null);
      setPhotoPreviewUrl(null);
    }

    setParsedSummary(
      `Extracted ${parsed.fullName}${parsed.referenceCode ? ` (Ref ${parsed.referenceCode})` : ''}${photoExtracted ? ' + portrait photo' : ''} from ${file.name}. Review fields below and click Register Applicant.`,
    );
  };

  const handleCvFileUpload = async (file: File) => {
    setCvParseError(null);
    setIsParsingCv(true);
    try {
      const parsed = await applicantsApi.parseCvFromFile(file);
      applyParsedCvToForm(parsed, file);
      pushToast({
        variant: 'success',
        title: 'CV fields extracted',
        description: `Auto-filled dossier for ${parsed.fullName}.`,
      });
    } catch (err: unknown) {
      let msg = 'Could not extract data from CV file.';
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data?.message) {
        msg = err.response.data.message;
      }
      setCvParseError(msg);
      pushToast({
        variant: 'error',
        title: 'CV auto-fill failed',
        description: msg,
      });
    } finally {
      setIsParsingCv(false);
    }
  };

  const handleLoadSampleCv = async () => {
    setCvParseError(null);
    setIsParsingCv(true);
    try {
      const response = await fetch(SAMPLE_GESGAR_CV_URL);
      if (!response.ok) {
        throw new Error('Could not load sample Gesgar CV PDF.');
      }
      const blob = await response.blob();
      const sampleFile = new File([blob], 'S6090_ZEMZEM_JEILAN_MUKANNED.pdf', {
        type: 'application/pdf',
      });
      const parsed = await applicantsApi.parseCvFromFile(sampleFile);
      applyParsedCvToForm(parsed, sampleFile);
      pushToast({
        variant: 'success',
        title: 'Sample Gesgar CV parsed',
        description: `Auto-filled dossier for ${parsed.fullName}.`,
      });
    } catch (err: unknown) {
      let msg = 'Could not extract data from the sample CV.';
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data?.message) {
        msg = err.response.data.message;
      } else if (err instanceof Error && err.message) {
        msg = err.message;
      }
      setCvParseError(msg);
      pushToast({
        variant: 'error',
        title: 'Sample CV auto-fill failed',
        description: msg,
      });
    } finally {
      setIsParsingCv(false);
    }
  };

  const resetModalState = () => {
    reset({
      referenceCode: '',
      fullName: '',
      age: 25,
      gender: 'FEMALE',
      nationality: 'Ethiopia',
      email: '',
      phone: '',
      religion: '',
      dateOfBirth: '',
      placeOfBirth: '',
      address: '',
      maritalStatus: '',
      childrenCount: undefined,
      heightCm: undefined,
      weightKg: undefined,
      contractPeriod: '',
      monthlySalary: '1,000 SR',
      jobCategory: 'Live-In Housemaid',
      jobTitle: '',
      experienceYears: 2,
      educationLevel: 'Secondary Certificate',
      skillsText: '',
      countriesText: '',
      passportNumber: '',
      passportIssueDate: '',
      passportPlaceOfIssue: '',
      passportExpiryDate: '',
      bio: '',
    });
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPendingCvFile(null);
    setPendingPhotoFile(null);
    setPhotoPreviewUrl(null);
    setParsedSummary(null);
    setCvParseError(null);
    setExtractedLanguages(undefined);
  };

  const openModal = () => {
    resetModalState();
    setIsModalOpen(true);
  };

  const handleDirectCvPickClick = () => {
    resetModalState();
    cvInputRef.current?.click();
  };

  const createMutation = useMutation({
    mutationFn: async (values: CreateApplicantValues) => {
      const created = await applicantsApi.create({
        referenceCode: values.referenceCode?.trim() || undefined,
        fullName: values.fullName,
        age: values.age,
        gender: values.gender,
        nationality: values.nationality,
        email: values.email?.trim() || undefined,
        phone: values.phone,
        religion: values.religion?.trim() || undefined,
        dateOfBirth: values.dateOfBirth?.trim() || undefined,
        placeOfBirth: values.placeOfBirth?.trim() || undefined,
        address: values.address?.trim() || undefined,
        maritalStatus: values.maritalStatus?.trim() || undefined,
        childrenCount: values.childrenCount,
        heightCm: values.heightCm,
        weightKg: values.weightKg,
        contractPeriod: values.contractPeriod?.trim() || undefined,
        monthlySalary: values.monthlySalary.trim(),
        jobCategory: values.jobCategory,
        jobTitle: values.jobTitle,
        experienceYears: values.experienceYears,
        educationLevel: values.educationLevel,
        skills: values.skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        languages: extractedLanguages,
        preferredCountries: values.countriesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        passportNumber: values.passportNumber,
        passportIssueDate: values.passportIssueDate?.trim() || undefined,
        passportPlaceOfIssue: values.passportPlaceOfIssue?.trim() || undefined,
        passportExpiryDate: values.passportExpiryDate,
        bio: values.bio,
      });

      let cvAttached = false;
      if (pendingCvFile) {
        try {
          await documentsApi.uploadDocumentFlow({
            applicantId: created.id,
            documentType: 'CV',
            file: pendingCvFile,
            approvedForPartnerView: false,
            onProgress: () => undefined,
          });
          cvAttached = true;
        } catch {
          cvAttached = false;
        }
      }

      let photoAttached = false;
      if (pendingPhotoFile) {
        try {
          await documentsApi.uploadDocumentFlow({
            applicantId: created.id,
            documentType: 'PROFILE_PHOTO',
            file: pendingPhotoFile,
            approvedForPartnerView: true,
            onProgress: () => undefined,
          });
          photoAttached = true;
        } catch {
          photoAttached = false;
        }
      }

      return { created, cvAttached, photoAttached };
    },
    onSuccess: ({ created, cvAttached, photoAttached }) => {
      const attachments = [cvAttached ? 'CV' : null, photoAttached ? 'Profile Photo' : null]
        .filter(Boolean)
        .join(' & ');
      pushToast({
        variant: 'success',
        title: 'Applicant registered',
        description: attachments
          ? `${created.fullName} (${created.referenceCode}) added and ${attachments} attached to vault.`
          : `${created.fullName} (${created.referenceCode}) added to registry.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      resetModalState();
      setIsModalOpen(false);
    },
    onError: (e) => {
      const message = axios.isAxiosError(e)
    ? e.response?.data?.message
    : undefined;

      pushToast({
        variant: 'error',
        title: 'Registration failed',
        //description: 'Could not register applicant. Verify all required fields and try again.',
      description: message || 'Could not register applicant. Verify all required fields and try again.',
      });
    },
  });

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setJobCategory('');
    setCountry('');
    setLanguage('');
    setVerificationState('ALL');
    setExpiringOnly(false);
    setManagedBy('');
  };

  return (
    <div className="space-y-5">
      <input
        ref={cvInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            if (!isModalOpen) {
              setIsModalOpen(true);
            }
            void handleCvFileUpload(file);
          }
          e.target.value = '';
        }}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Applicants Directory
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Search, filter, and audit candidate verification readiness and document expiry dates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleDirectCvPickClick}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded-md hover:bg-brand-100 whitespace-nowrap shrink-0"
          >
            <FileUp className="w-4 h-4" />
            Upload CV &amp; Auto-Fill
          </button>
          <button
            type="button"
            onClick={openModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Register Applicant
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ref code, passport, or skill..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PlacementStatus | '')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              aria-label="Filter by status"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={jobCategory}
              onChange={(e) => setJobCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              aria-label="Filter by job category"
            >
              <option value="">All Categories</option>
              <option value="Live-In Housemaid">Live-In Housemaid</option>
              <option value="General Housekeeping">General Housekeeping</option>
              <option value="Housekeeper & Childcare">Housekeeper &amp; Childcare</option>
              <option value="Housekeeper & Elderly Care">Housekeeper &amp; Elderly Care</option>
              <option value="Villa & Estate Housekeeping">Villa &amp; Estate Housekeeping</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              aria-label="Filter by target country"
            >
              <option value="">All Countries</option>
              <option value="UAE">UAE</option>
              <option value="Saudi Arabia">Saudi Arabia</option>
              <option value="Qatar">Qatar</option>
              <option value="Kuwait">Kuwait</option>
              <option value="Singapore">Singapore</option>
              <option value="Cyprus">Cyprus</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={verificationState}
              onChange={(e) =>
                setVerificationState(
                  e.target.value as 'ALL' | 'FULLY_VERIFIED' | 'PENDING_DOCS' | 'HAS_REJECTED',
                )
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
              aria-label="Filter by verification status"
            >
              <option value="ALL">All Verification</option>
              <option value="FULLY_VERIFIED">Fully Verified</option>
              <option value="PENDING_DOCS">Pending Docs</option>
              <option value="HAS_REJECTED">Has Rejected Docs</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="lang-filter" className="text-xs text-slate-600">
                Language:
              </label>
              <select
                id="lang-filter"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="">Any</option>
                <option value="English">English</option>
                <option value="Arabic">Arabic</option>
                <option value="Tagalog">Tagalog</option>
                <option value="Mandarin">Mandarin</option>
              </select>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2">
                <label htmlFor="cv-manager-filter" className="text-xs text-slate-600">
                  CV / Managed By:
                </label>
                <select
                  id="cv-manager-filter"
                  value={managedBy}
                  onChange={(e) => setManagedBy(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                  aria-label="Filter by user who uploaded and manages CV"
                >
                  <option value="">All Staff &amp; Admins</option>
                  {cvManagerOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={expiringOnly}
                onChange={(e) => setExpiringOnly(e.target.checked)}
                className="rounded border-slate-300 text-brand-700 focus:ring-brand-500"
              />
              Expiring / Expired Passports &amp; Visas (≤60 days)
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {data ? `${data.total} applicants` : '—'}
            </span>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
            >
              Reset filters
            </button>
          </div>
        </div>
      </div>

      {/* High-density table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-4 py-2.5">Applicant</th>
                <th className="px-4 py-2.5">Role &amp; Experience</th>
                <th className="px-4 py-2.5">Target &amp; Languages</th>
                <th className="px-4 py-2.5">Passport Expiry</th>
                <th className="px-4 py-2.5 text-right">Docs Verified</th>
                <th className="px-4 py-2.5">Status</th>
                {isAdmin && <th className="px-4 py-2.5">CV &amp; Manager</th>}
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {isLoading ? (
                <TableRowSkeleton rows={6} cols={isAdmin ? 8 : 7} />
              ) : isError ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-10 text-center">
                    <p className="text-sm text-slate-700 mb-2">Failed to load applicants directory.</p>
                    <button
                      type="button"
                      onClick={() => void refetch()}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-800">No applicants match your filters</p>
                    <p className="text-xs text-slate-500">
                      Adjust search criteria or register a new candidate profile.
                    </p>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-2 px-3 py-1.5 text-xs font-medium text-brand-700 border border-brand-200 bg-brand-50 rounded-md"
                    >
                      Clear Filters
                    </button>
                  </td>
                </tr>
              ) : (
                data.items.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50/80 transition-colors h-11">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/agency/applicants/${app.id}`}
                        className="font-medium text-slate-900 hover:text-brand-700 block"
                      >
                        {app.fullName}
                      </Link>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        {app.referenceCode} · {app.nationality}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="text-xs font-medium text-slate-800">{app.jobTitle}</p>
                      <p className="text-xs text-slate-500">
                        {app.jobCategory} ·{' '}
                        <span className="font-mono tabular-nums">{app.experienceYears} yrs</span> ·{' '}
                        <span className="font-mono tabular-nums">{app.monthlySalary}/mo</span>
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      <p className="truncate max-w-[180px]">{app.preferredCountries.join(', ')}</p>
                      <p className="text-slate-500 truncate max-w-[180px]">
                        {app.languages.map((l) => l.language).join(' · ')}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <ExpiryAlertInline dateStr={app.passportExpiryDate} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-700">
                      {app.documentsVerifiedCount}/{app.documentsTotalCount}
                    </td>
                    <td className="px-4 py-2.5">
                      <PlacementStatusTag status={app.placementStatus} />
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-2.5 text-xs">
                        <p className="font-medium text-slate-800 truncate max-w-[150px]">
                          {app.cvUploadedByName || app.managedByName || app.createdByName || '—'}
                        </p>
                        {app.cvUploadedByName &&
                          app.managedByName &&
                          app.cvUploadedByName !== app.managedByName && (
                            <p className="text-[11px] text-slate-500 truncate max-w-[150px]">
                              Mgr: {app.managedByName}
                            </p>
                          )}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQrApplicant(app)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#7d6e2c] bg-[#9f8e3e]/10 hover:bg-[#9f8e3e]/20 border border-[#9f8e3e]/30 rounded whitespace-nowrap"
                          title={`Download branded QR for ${app.fullName}`}
                        >
                          <QrCode className="w-3.5 h-3.5 text-[#9f8e3e]" />
                          QR
                        </button>
                      <Link
                        to={`/agency/applicants/${app.id}`}
                        className="inline-flex items-center px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 border border-slate-200 rounded"
                      >
                        Vault &amp; Profile
                      </Link>
                    </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Applicant Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Register New Applicant</h3>
                <p className="text-[11px] text-slate-500">
                  Upload a candidate CV to extract all dossier fields automatically, or fill manually.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit((vals) => createMutation.mutate(vals))}
              className="p-5 overflow-y-auto space-y-5"
            >
              {/* CV Upload & Auto-Fill Box */}
              <div className="border border-brand-200 bg-brand-50/50 rounded-lg p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-brand-700 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Upload Candidate CV to Auto-Fill (PDF / Image)
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Automatically extracts personal details, passport dates, skills, and attaches the CV to the Document Vault.
                      </p>
                    </div>
                  </div>
                  {/* <button
                    type="button"
                    disabled={isParsingCv}
                    onClick={() => void handleLoadSampleCv()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-brand-800 bg-white border border-brand-300 rounded-md hover:bg-brand-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Try Sample CV (S6090)
                  </button> */}
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingCv(true);
                  }}
                  onDragLeave={() => setIsDraggingCv(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingCv(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleCvFileUpload(file);
                  }}
                  onClick={() => !isParsingCv && cvInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isParsingCv) {
                      cvInputRef.current?.click();
                    }
                  }}
                  className={`border-2 border-dashed rounded-md p-4 text-center cursor-pointer transition-colors ${
                    isDraggingCv
                      ? 'border-brand-500 bg-brand-100/70'
                      : 'border-brand-300 bg-white hover:border-brand-500'
                  }`}
                >
                  {isParsingCv ? (
                    <div className="flex items-center justify-center gap-2 py-1 text-xs font-medium text-brand-800">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Scanning CV document and extracting applicant fields...
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs text-slate-700">
                      <FileUp className="w-4 h-4 text-brand-700 shrink-0" />
                      <span>
                        <strong className="font-semibold text-brand-800">Click to select a CV</strong> or
                        drag &amp; drop PDF / JPG / PNG here
                      </span>
                    </div>
                  )}
                </div>

                {parsedSummary && (
                  <div className="flex items-start justify-between gap-3 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <div className="flex items-start gap-3">
                      {photoPreviewUrl ? (
                        <img
                          src={photoPreviewUrl}
                          alt="Extracted candidate portrait"
                          className="w-12 h-12 rounded-md object-cover border border-emerald-300 shrink-0 bg-white"
                        />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1">
                        <p>{parsedSummary}</p>
                        {pendingPhotoFile && (
                          <p className="text-[11px] text-emerald-800 font-medium">
                            Portrait photo extracted from CV and queued for the Profile Photo slot.
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {pendingCvFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setPendingCvFile(null);
                            setParsedSummary(null);
                          }}
                          className="text-[11px] font-medium text-emerald-800 underline"
                        >
                          Detach CV
                        </button>
                      )}
                      {pendingPhotoFile && (
                        <button
                          type="button"
                          onClick={() => {
                            if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
                            setPendingPhotoFile(null);
                            setPhotoPreviewUrl(null);
                          }}
                          className="text-[11px] font-medium text-emerald-800 underline"
                        >
                          Remove Photo
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {cvParseError && (
                  <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {cvParseError}
                  </div>
                )}
              </div>

              {/* Core Registration Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    {...register('fullName')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.fullName && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.fullName.message}</p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Ref No.</label>
                    <input
                      {...register('referenceCode')}
                      placeholder="Auto"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Age</label>
                    <input
                      type="number"
                      {...register('age')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                    {errors.age && (
                      <p className="text-[11px] text-red-600 mt-1">{errors.age.message}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                    <select
                      {...register('gender')}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="FEMALE">Female</option>
                      <option value="MALE">Male</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="email"
                    {...register('email')}
                    placeholder="Optional if absent on CV"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.email && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.email.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    {...register('phone')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                  {errors.phone && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.phone.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nationality</label>
                  <input
                    {...register('nationality')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.nationality && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.nationality.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Job Category</label>
                  <select
                    {...register('jobCategory')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Live-In Housemaid">Live-In Housemaid</option>
                    <option value="General Housekeeping">General Housekeeping</option>
                    <option value="Housekeeper & Childcare">Housekeeper &amp; Childcare</option>
                    <option value="Housekeeper & Elderly Care">Housekeeper &amp; Elderly Care</option>
                    <option value="Villa & Estate Housekeeping">Villa &amp; Estate Housekeeping</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Job Title</label>
                  <input
                    {...register('jobTitle')}
                    placeholder="e.g. Live-In Housemaid"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.jobTitle && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.jobTitle.message}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Exp (Years)</label>
                    <input
                      type="number"
                      {...register('experienceYears')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Monthly Salary
                    </label>
                    <input
                      {...register('monthlySalary')}
                      placeholder="1,000 SR"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                    {errors.monthlySalary && (
                      <p className="text-[11px] text-red-600 mt-1">
                        {errors.monthlySalary.message}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Passport Number
                  </label>
                  <input
                    {...register('passportNumber')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                  {errors.passportNumber && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.passportNumber.message}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Passport Expiry Date
                  </label>
                  <input
                    type="date"
                    {...register('passportExpiryDate')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                  {errors.passportExpiryDate && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {errors.passportExpiryDate.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Education Level</label>
                  <input
                    {...register('educationLevel')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Countries
                  </label>
                  <input
                    {...register('countriesText')}
                    placeholder="Saudi Arabia, UAE, Qatar"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.countriesText && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.countriesText.message}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Skills (comma separated)
                  </label>
                  <input
                    {...register('skillsText')}
                    placeholder="Cleaning, Washing, Ironing, Baby Sitting, Children Care"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.skillsText && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.skillsText.message}</p>
                  )}
                </div>
              </div>

              {/* Extended Dossier Fields from CV */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <p className="text-xs font-semibold text-slate-700">
                  Personal Dossier &amp; Contract Details (Auto-filled from CV / Optional)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Religion
                    </label>
                    <input
                      {...register('religion')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      {...register('dateOfBirth')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Place of Birth
                    </label>
                    <input
                      {...register('placeOfBirth')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Address / Region
                    </label>
                    <input
                      {...register('address')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Marital Status
                    </label>
                    <input
                      {...register('maritalStatus')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Children
                    </label>
                    <input
                      type="number"
                      {...register('childrenCount')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Height (cm)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      {...register('heightCm')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Weight (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      {...register('weightKg')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Contract Period
                    </label>
                    <input
                      {...register('contractPeriod')}
                      placeholder="2 Years"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Passport Issue Date
                    </label>
                    <input
                      type="date"
                      {...register('passportIssueDate')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Place of Issue
                    </label>
                    <input
                      {...register('passportPlaceOfIssue')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Professional Bio
                </label>
                <textarea
                  rows={3}
                  {...register('bio')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {errors.bio && <p className="text-[11px] text-red-600 mt-1">{errors.bio.message}</p>}
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">
                  {pendingCvFile && pendingPhotoFile
                    ? `Ready to attach CV (${pendingCvFile.name}) & Profile Photo`
                    : pendingCvFile
                      ? `CV ready to attach: ${pendingCvFile.name}`
                      : pendingPhotoFile
                        ? `Profile photo ready: ${pendingPhotoFile.name}`
                        : 'No CV file attached yet'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createMutation.isPending || isParsingCv}
                    className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {createMutation.isPending ? 'Saving...' : 'Register Applicant'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      <ApplicantQrModal applicant={qrApplicant} onClose={() => setQrApplicant(null)} />
    </div>
  );
}
