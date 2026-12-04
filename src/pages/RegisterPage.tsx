import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AlertCircle, ArrowLeft, ArrowRight, Building2, Lock, Mail, RotateCcw, Upload, User } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { CompanyLogo } from '../components/CompanyLogo';
import { PartnerAgencyLogo } from '../components/PartnerAgencyLogo';
import { useToast } from '../components/ToastContext';

const HOUSEKEEPING_CATEGORIES = [
  'Live-In Housemaid',
  'General Housekeeping',
  'Housekeeper & Childcare',
  'Housekeeper & Elderly Care',
  'Villa & Estate Housekeeping',
] as const;

const registerSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    email: z.string().email('Enter a valid work email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(8, 'Confirm your password'),
    agencyName: z.string().min(2, 'Agency name is required'),
    registrationNumber: z.string().min(3, 'License or registration number is required'),
    contactPhone: z.string().optional(),
    country: z.string().min(2, 'Primary operating country is required'),
    allowedCountriesText: z.string().min(2, 'Specify at least one placement country'),
    allowedCategories: z
      .array(z.string())
      .min(1, 'Select at least one housekeeping category'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerPartnerAccount } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string>('');

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      agencyName: '',
      registrationNumber: '',
      contactPhone: '',
      country: 'UAE',
      allowedCountriesText: 'UAE, Saudi Arabia',
      allowedCategories: ['Live-In Housemaid', 'General Housekeeping'],
    },
  });

  const selectedCategories = watch('allowedCategories');
  const agencyNameValue = watch('agencyName');

  const handleLogoUpload = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({
        variant: 'error',
        title: 'Invalid logo file',
        description: 'Upload a PNG, JPG, WebP, or SVG image.',
      });
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      pushToast({
        variant: 'error',
        title: 'Logo file too large',
        description: 'Please choose an image up to 1.5 MB.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleCategory = (cat: string) => {
    const exists = selectedCategories.includes(cat);
    const next = exists
      ? selectedCategories.filter((item) => item !== cat)
      : [...selectedCategories, cat];
    setValue('allowedCategories', next, { shouldValidate: true });
  };

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const allowedCountries = values.allowedCountriesText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      await registerPartnerAccount({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
        agencyName: values.agencyName.trim(),
        registrationNumber: values.registrationNumber.trim(),
        contactPhone: values.contactPhone?.trim() || undefined,
        logoUrl: logoUrl || undefined,
        country: values.country.trim(),
        allowedCountries: allowedCountries.length > 0 ? allowedCountries : [values.country.trim()],
        allowedCategories: values.allowedCategories,
      });

      pushToast({
        variant: 'success',
        title: 'Partner account registered',
        description: 'Your partner agency workspace is ready.',
      });
      navigate('/partner/candidates', { replace: true });
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const msg = (err.response?.data as { message?: string } | undefined)?.message;
        setServerError(msg || 'Unable to register partner agency account.');
      } else {
        setServerError('Unable to register partner agency account.');
      }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
        {/* Left brand & context column */}
        <div className="lg:col-span-5 bg-slate-900 text-slate-100 p-8 flex flex-col justify-between">
          <div>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white mb-6"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sign In
            </Link>
            <CompanyLogo variant="dark" size="lg" />
            <p className="mt-4 text-sm text-slate-300 leading-relaxed">
              Register your overseas domestic placement agency to browse pre-screened housemaids,
              review passport &amp; medical clearances, and place exclusive candidate holds.
            </p>
          </div>

          <div className="mt-10 pt-6 border-t border-slate-800 space-y-2.5 text-xs text-slate-300">
            <p className="font-medium text-slate-400">Partner Onboarding Policy</p>
            <p>Self-registered accounts are provisioned with Partner Agency portal access.</p>
            <p>Internal Gesgar Agency staff accounts are provisioned by system administrators.</p>
          </div>
        </div>

        {/* Right registration form */}
        <div className="lg:col-span-7 p-8">
          <h2 className="font-display text-xl font-semibold text-slate-900">
            Register Partner Agency Account
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Create your agency organization profile and primary recruiter login.
          </p>

          {serverError && (
            <div className="mt-4 p-3 rounded-md bg-red-50 border border-red-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
              <p className="text-xs text-red-800">{serverError}</p>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="reg-fullName" className="block text-xs font-medium text-slate-700 mb-1">
                  Primary Recruiter Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-fullName"
                    type="text"
                    {...register('fullName')}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                    placeholder="Layla Al-Mansoori"
                  />
                </div>
                {errors.fullName && (
                  <p className="mt-1 text-xs text-red-600">{errors.fullName.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    {...register('email')}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                    placeholder="recruit@partneragency.ae"
                  />
                </div>
                {errors.email && (
                  <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="reg-agencyName" className="block text-xs font-medium text-slate-700 mb-1">
                  Partner Agency Name
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-agencyName"
                    type="text"
                    {...register('agencyName')}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                    placeholder="Gulf Crown Domestic Staffing"
                  />
                </div>
                {errors.agencyName && (
                  <p className="mt-1 text-xs text-red-600">{errors.agencyName.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-regNum" className="block text-xs font-medium text-slate-700 mb-1">
                  Trade / Labor License No.
                </label>
                <input
                  id="reg-regNum"
                  type="text"
                  {...register('registrationNumber')}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                  placeholder="UAE-MOHRE-4029"
                />
                {errors.registrationNumber && (
                  <p className="mt-1 text-xs text-red-600">{errors.registrationNumber.message}</p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 p-3 rounded-md border border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-3 min-w-0">
                <PartnerAgencyLogo
                  name={agencyNameValue || 'Partner Agency'}
                  logoUrl={logoUrl || undefined}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-800">Agency Logo (Optional)</p>
                  <p className="text-[11px] text-slate-500">
                    PNG, JPG, WebP, or SVG up to 1.5 MB. Displayed in your partner portal.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  {logoUrl ? 'Replace' : 'Upload Logo'}
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.svg,image/*"
                    className="hidden"
                    onChange={(e) => {
                      handleLogoUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl('')}
                    className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label htmlFor="reg-country" className="block text-xs font-medium text-slate-700 mb-1">
                  Agency Country
                </label>
                <input
                  id="reg-country"
                  type="text"
                  {...register('country')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                  placeholder="UAE"
                />
                {errors.country && (
                  <p className="mt-1 text-xs text-red-600">{errors.country.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                  Office Phone
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  {...register('contactPhone')}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                  placeholder="+971 4 555 0190"
                />
              </div>

              <div>
                <label htmlFor="reg-allowedCountries" className="block text-xs font-medium text-slate-700 mb-1">
                  Placement Countries
                </label>
                <input
                  id="reg-allowedCountries"
                  type="text"
                  {...register('allowedCountriesText')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                  placeholder="UAE, Saudi Arabia"
                />
                {errors.allowedCountriesText && (
                  <p className="mt-1 text-xs text-red-600">{errors.allowedCountriesText.message}</p>
                )}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Housekeeping Staffing Categories
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {HOUSEKEEPING_CATEGORIES.map((category) => {
                  const checked = selectedCategories.includes(category);
                  return (
                    <label
                      key={category}
                      className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-brand-500 bg-brand-50 text-brand-900 font-medium'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(category)}
                        className="rounded border-slate-300 text-brand-700 focus:ring-brand-500"
                      />
                      <span>{category}</span>
                    </label>
                  );
                })}
              </div>
              {errors.allowedCategories && (
                <p className="mt-1 text-xs text-red-600">{errors.allowedCategories.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-password"
                    type="password"
                    autoComplete="new-password"
                    {...register('password')}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                    placeholder="Minimum 8 characters"
                  />
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-confirm"
                    type="password"
                    autoComplete="new-password"
                    {...register('confirmPassword')}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
                    placeholder="Re-enter password"
                  />
                </div>
                {errors.confirmPassword && (
                  <p className="mt-1 text-xs text-red-600">{errors.confirmPassword.message}</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap"
            >
              {isSubmitting ? 'Creating Partner Workspace...' : 'Create Partner Account'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="mt-5 text-xs text-slate-600 text-center">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-brand-700 hover:text-brand-800">
              Sign in to existing account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
