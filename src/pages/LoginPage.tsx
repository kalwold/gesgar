import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AlertCircle, ArrowRight, Lock, Mail } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { CompanyLogo } from '../components/CompanyLogo';
import type { AuthUser } from '../types';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  {
    label: 'Agency Admin',
    roleDetail: 'Full housekeeping ops & quotas',
    email: 'admin@meridianmobility.org',
    password: 'Password123!',
  },
  {
    label: 'Operations Staff',
    roleDetail: 'Document & medical clearance screening',
    email: 'staff@meridianmobility.org',
    password: 'Password123!',
  },
  {
    label: 'Partner: Al-Zahra Domestic',
    roleDetail: 'UAE & Saudi Arabia household staffing',
    email: 'recruit@alzahradomestic.ae',
    password: 'Password123!',
  },
  {
    label: 'Partner: EuroHome Staffing',
    roleDetail: 'Singapore, Cyprus & EU housekeeping',
    email: 'talent@eurohomestaffing.com',
    password: 'Password123!',
  },
];

function getLoginErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    if (!err.response) {
      return 'Unable to reach the authentication server. Please verify the server is running and try again.';
    }
    const data = err.response.data as { message?: string } | string | undefined;
    if (typeof data === 'object' && data !== null && typeof data.message === 'string' && data.message.trim()) {
      return data.message;
    }
    if (err.response.status === 401 || err.response.status === 403) {
      return 'Invalid credentials or inactive account. Please verify your email and password.';
    }
    return `Authentication service returned HTTP ${err.response.status}. Please refresh and try again.`;
  }
  return 'Sign-in failed unexpectedly. Please try again.';
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const routeAfterLogin = (user: AuthUser) => {
    if (user.role === 'PARTNER_AGENCY') {
      navigate('/partner/candidates', { replace: true });
    } else {
      navigate('/agency/dashboard', { replace: true });
    }
  };

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const user = await login({
        email: values.email.trim(),
        password: values.password,
      });
      routeAfterLogin(user);
    } catch (err) {
      setServerError(getLoginErrorMessage(err));
    }
  };

  const handleQuickDemo = async (email: string, password: string) => {
    setValue('email', email);
    setValue('password', password);
    setServerError(null);
    try {
      const user = await login({ email, password });
      routeAfterLogin(user);
    } catch (err) {
      setServerError(getLoginErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
        {/* Left brand & context column */}
        <div className="lg:col-span-5 bg-slate-900 text-slate-100 p-8 flex flex-col justify-between">
          <div>
            <CompanyLogo variant="dark" size="lg" />
            <p className="mt-4 text-sm text-slate-300 leading-relaxed">
              International housekeeping &amp; housemaid placement operations, verified compliance
              vaults, and exclusive partner recruitment pipelines.
            </p>
          </div>

          {/* <div className="mt-10 pt-6 border-t border-slate-800 space-y-3">
            <p className="text-xs font-medium text-slate-400">Role-Scoped Portals</p>
            <div className="space-y-2 text-xs text-slate-300">
              <p>Internal Agency — Housemaid passport, visa, and medical clearance verification</p>
              <p>Partner Agency — Exclusive domestic candidate pool, intro videos, and atomic picks</p>
            </div>
          </div> */}
        </div>

        {/* Right sign-in form */}
        <div className="lg:col-span-7 p-8">
          <h2 className="font-display text-xl font-semibold text-slate-900">Sign in to your workspace</h2>
          <p className="text-sm text-slate-500 mt-1">
            Use your agency credentials or select a pre-configured role below.
          </p>

          {serverError && (
            <div className="mt-4 p-3 rounded-md bg-red-50 border border-red-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
              <p className="text-xs text-red-800">{serverError}</p>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-700 mb-1">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  {...register('email')}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
                  placeholder="name@organization.org"
                />
              </div>
              {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  {...register('password')}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
                  placeholder="Enter password"
                />
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white text-sm font-medium rounded-md transition-colors"
            >
              {isSubmitting ? 'Authenticating...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
            <span>New overseas recruitment partner?</span>
            <Link
              to="/register"
              className="font-semibold text-brand-700 hover:text-brand-800 whitespace-nowrap"
            >
              Register a Partner Agency
            </Link>
          </div> */}

          {/* Role quick access for evaluation */}
          {/* <div className="mt-7 pt-6 border-t border-slate-200">
            <div className="flex items-center justify-between gap-2 mb-3">
              <p className="text-xs font-medium text-slate-600">Quick Role Access (click to sign in)</p>
              <span className="text-[11px] text-slate-500 font-mono">Pass: Password123!</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleQuickDemo(acc.email, acc.password)}
                  className="text-left p-2.5 rounded-md border border-slate-200 hover:border-brand-500 hover:bg-brand-50/50 transition-colors"
                >
                  <p className="text-xs font-semibold text-slate-900">{acc.label}</p>
                  <p className="text-[11px] font-mono text-brand-700 mt-0.5 truncate">{acc.email}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">{acc.roleDetail}</p>
                </button>
              ))}
            </div>
          </div> */}
        </div>
      </div>
    </div>
  );
}
