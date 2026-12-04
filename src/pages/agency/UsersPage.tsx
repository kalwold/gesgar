import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import axios from 'axios';
import {
  Ban,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { agenciesApi, usersApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { PartnerAgencyLogo } from '../../components/PartnerAgencyLogo';
import { useToast } from '../../components/ToastContext';
import type { SystemUser, UserRole, UserStatus } from '../../types';

const createUserSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    email: z.string().email('Enter a valid work email'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    role: z.enum(['ADMIN', 'STAFF', 'PARTNER_AGENCY']),
    agencyId: z.string().optional(),
  })
  .refine((vals) => vals.role !== 'PARTNER_AGENCY' || Boolean(vals.agencyId), {
    message: 'Select a partner agency for partner accounts',
    path: ['agencyId'],
  });

type CreateUserFormValues = z.infer<typeof createUserSchema>;

const editUserSchema = z
  .object({
    fullName: z.string().min(2, 'Full name is required'),
    role: z.enum(['ADMIN', 'STAFF', 'PARTNER_AGENCY']),
    agencyId: z.string().optional(),
    status: z.enum(['ACTIVE', 'SUSPENDED']),
  })
  .refine((vals) => vals.role !== 'PARTNER_AGENCY' || Boolean(vals.agencyId), {
    message: 'Select a partner agency for partner accounts',
    path: ['agencyId'],
  });

type EditUserFormValues = z.infer<typeof editUserSchema>;

const resetPasswordSchema = z
  .object({
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(8, 'Confirm the new password'),
  })
  .refine((vals) => vals.password === vals.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

const ROLE_LABELS: Record<UserRole, { label: string; style: string }> = {
  ADMIN: {
    label: 'Administrator',
    style: 'bg-slate-900 text-white border-slate-900',
  },
  STAFF: {
    label: 'Operations Staff',
    style: 'bg-brand-50 text-brand-800 border-brand-200',
  },
  PARTNER_AGENCY: {
    label: 'Partner Recruiter',
    style: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};

function formatDateTime(iso?: string | null) {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | UserStatus>('ALL');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SystemUser | null>(null);
  const [resetTarget, setResetTarget] = useState<SystemUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SystemUser | null>(null);

  const {
    data: users,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['system-users'],
    queryFn: () => usersApi.list(),
  });

  const { data: agencies } = useQuery({
    queryKey: ['partner-agencies'],
    queryFn: agenciesApi.list,
  });

  const filteredUsers = useMemo(() => {
    const list = users || [];
    const q = search.trim().toLowerCase();
    return list.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (q) {
        const matches =
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.agencyName && u.agencyName.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const kpis = useMemo(() => {
    const list = users || [];
    return {
      total: list.length,
      internal: list.filter((u) => u.role === 'ADMIN' || u.role === 'STAFF').length,
      partner: list.filter((u) => u.role === 'PARTNER_AGENCY').length,
      suspended: list.filter((u) => u.status === 'SUSPENDED').length,
    };
  }, [users]);

  // Create form
  const {
    register: regCreate,
    handleSubmit: handleCreate,
    watch: watchCreate,
    reset: resetCreate,
    formState: { errors: createErrors },
  } = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      role: 'STAFF',
      agencyId: '',
    },
  });
  const createRole = watchCreate('role');

  // Edit form
  const {
    register: regEdit,
    handleSubmit: handleEdit,
    watch: watchEdit,
    reset: resetEdit,
    formState: { errors: editErrors },
  } = useForm<EditUserFormValues>({
    resolver: zodResolver(editUserSchema),
  });
  const editRole = watchEdit('role');

  // Reset password form
  const {
    register: regPwd,
    handleSubmit: handlePwd,
    reset: resetPwdForm,
    formState: { errors: pwdErrors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
  });

  const openEditModal = (u: SystemUser) => {
    setEditingUser(u);
    resetEdit({
      fullName: u.fullName,
      role: u.role,
      agencyId: u.agencyId || '',
      status: u.status,
    });
  };

  const openResetPwdModal = (u: SystemUser) => {
    setResetTarget(u);
    resetPwdForm({ password: '', confirmPassword: '' });
  };

  const createMutation = useMutation({
    mutationFn: (values: CreateUserFormValues) =>
      usersApi.create({
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        password: values.password,
        role: values.role,
        agencyId: values.role === 'PARTNER_AGENCY' ? values.agencyId : undefined,
      }),
    onSuccess: (created) => {
      pushToast({
        variant: 'success',
        title: 'User account registered',
        description: `${created.fullName} (${created.email}) can now sign in.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['system-users'] });
      setCreateOpen(false);
      resetCreate();
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Could not register user',
        description: msg || 'Please check the account details and try again.',
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: EditUserFormValues }) =>
      usersApi.update(id, {
        fullName: values.fullName.trim(),
        role: values.role,
        agencyId: values.role === 'PARTNER_AGENCY' ? values.agencyId : undefined,
        status: values.status,
      }),
    onSuccess: (updated) => {
      pushToast({
        variant: 'success',
        title: 'User permissions updated',
        description: `${updated.fullName} updated (${ROLE_LABELS[updated.role].label}).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['system-users'] });
      setEditingUser(null);
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Update rejected',
        description: msg || 'Unable to update user account.',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: UserStatus }) =>
      usersApi.update(id, { status }),
    onSuccess: (updated) => {
      pushToast({
        variant: updated.status === 'ACTIVE' ? 'success' : 'warning',
        title: updated.status === 'ACTIVE' ? 'Account reactivated' : 'Account suspended',
        description: `${updated.fullName} is now ${updated.status.toLowerCase()}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['system-users'] });
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Status change failed',
        description: msg || 'Could not update user status.',
      });
    },
  });

  const resetPwdMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      usersApi.resetPassword(id, password),
    onSuccess: () => {
      pushToast({
        variant: 'success',
        title: 'Password updated',
        description: `Credentials rotated for ${resetTarget?.email}.`,
      });
      setResetTarget(null);
      resetPwdForm();
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Password reset failed',
        description: msg || 'Could not reset user password.',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => usersApi.remove(id),
    onSuccess: () => {
      pushToast({
        variant: 'info',
        title: 'User account removed',
        description: `${deleteTarget?.email} has been revoked and removed.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['system-users'] });
      setDeleteTarget(null);
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Removal blocked',
        description: msg || 'Could not delete user account.',
      });
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            User Management &amp; Access Control
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Provision internal compliance staff, manage role assignments, suspend accounts, and
            reset partner portal credentials.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          Register User
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Total Registered Users</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Internal Staff &amp; Admins</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-brand-700 mt-1">
            {kpis.internal}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Partner Agency Recruiters</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {kpis.partner}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Suspended Accounts</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-red-700 mt-1">
            {kpis.suspended}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by full name, work email, or partner agency..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
            aria-label="Filter by role"
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="ALL">All Roles</option>
            <option value="ADMIN">Administrators</option>
            <option value="STAFF">Operations Staff</option>
            <option value="PARTNER_AGENCY">Partner Recruiters</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | UserStatus)}
            aria-label="Filter by status"
            className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="SUSPENDED">Suspended Only</option>
          </select>
        </div>
      </div>

      {/* User Directory Table */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
          ))}
        </div>
      ) : isError || !users ? (
        <div className="bg-white border border-red-200 rounded-lg p-6 text-center">
          <p className="text-sm text-slate-800 mb-3">Could not load registered user accounts.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-brand-700" />
              <span className="text-xs font-semibold text-slate-800">
                System Accounts ({filteredUsers.length})
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="px-5 py-2.5">User &amp; Email</th>
                  <th className="px-5 py-2.5">Role</th>
                  <th className="px-5 py-2.5">Organization Scope</th>
                  <th className="px-5 py-2.5">Last Sign-In</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                      No user accounts match the current search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const roleMeta = ROLE_LABELS[u.role];
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{u.fullName}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded">
                                You
                              </span>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-slate-500 mt-0.5">{u.email}</p>
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${roleMeta.style}`}
                          >
                            {roleMeta.label}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-slate-600">
                          {u.role === 'PARTNER_AGENCY' ? (
                            <span className="inline-flex items-center gap-2">
                              <PartnerAgencyLogo
                                agencyId={u.agencyId}
                                name={u.agencyName || u.agencyId || 'Partner Agency'}
                                logoUrl={u.agencyLogoUrl}
                                size="xs"
                              />
                              <span>{u.agencyName || u.agencyId || 'Partner Agency'}</span>
                            </span>
                          ) : (
                            'Gesgar Internal'
                          )}
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatDateTime(u.lastLoginAt)}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${
                              u.status === 'ACTIVE'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-red-50 text-red-800 border-red-200'
                            }`}
                          >
                            {u.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                              title="Edit user role or details"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => openResetPwdModal(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                              title="Reset password"
                            >
                              <KeyRound className="w-3 h-3" />
                              Password
                            </button>
                            <button
                              type="button"
                              disabled={isSelf || toggleStatusMutation.isPending}
                              onClick={() =>
                                toggleStatusMutation.mutate({
                                  id: u.id,
                                  status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap disabled:opacity-40 ${
                                u.status === 'ACTIVE'
                                  ? 'text-amber-800 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                  : 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              {u.status === 'ACTIVE' ? (
                                <>
                                  <Ban className="w-3 h-3" />
                                  Suspend
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  Activate
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => setDeleteTarget(u)}
                              className="p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30 rounded border border-transparent hover:border-red-200"
                              aria-label={`Remove ${u.fullName}`}
                              title="Remove user account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Register User Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Register New User Account</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreate((vals) => createMutation.mutate(vals))}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  {...regCreate('fullName')}
                  placeholder="Samuel Mensah"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {createErrors.fullName && (
                  <p className="text-[11px] text-red-600 mt-1">{createErrors.fullName.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Work Email</label>
                <input
                  type="email"
                  {...regCreate('email')}
                  placeholder="name@meridianmobility.org"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {createErrors.email && (
                  <p className="text-[11px] text-red-600 mt-1">{createErrors.email.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Temporary Password
                </label>
                <input
                  type="password"
                  {...regCreate('password')}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {createErrors.password && (
                  <p className="text-[11px] text-red-600 mt-1">{createErrors.password.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">System Role</label>
                <select
                  {...regCreate('role')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="STAFF">Operations Staff (Screening &amp; Vaults)</option>
                  <option value="ADMIN">Agency Administrator (Full Control)</option>
                  <option value="PARTNER_AGENCY">Partner Agency Recruiter</option>
                </select>
              </div>

              {createRole === 'PARTNER_AGENCY' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Linked Partner Agency
                  </label>
                  <select
                    {...regCreate('agencyId')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select accredited partner agency...</option>
                    {(agencies || []).map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name} ({ag.country})
                      </option>
                    ))}
                  </select>
                  {createErrors.agencyId && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {createErrors.agencyId.message}
                    </p>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {createMutation.isPending ? 'Creating...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Edit User Permissions</h3>
                <p className="text-[11px] font-mono text-slate-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleEdit((vals) =>
                updateMutation.mutate({ id: editingUser.id, values: vals }),
              )}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  {...regEdit('fullName')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {editErrors.fullName && (
                  <p className="text-[11px] text-red-600 mt-1">{editErrors.fullName.message}</p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    {...regEdit('role')}
                    disabled={editingUser.id === currentUser?.id}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                  >
                    <option value="STAFF">Operations Staff</option>
                    <option value="ADMIN">Administrator</option>
                    <option value="PARTNER_AGENCY">Partner Recruiter</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Account Status
                  </label>
                  <select
                    {...regEdit('status')}
                    disabled={editingUser.id === currentUser?.id}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white disabled:bg-slate-100"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                </div>
              </div>

              {editRole === 'PARTNER_AGENCY' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Linked Partner Agency
                  </label>
                  <select
                    {...regEdit('agencyId')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select accredited partner agency...</option>
                    {(agencies || []).map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name} ({ag.country})
                      </option>
                    ))}
                  </select>
                  {editErrors.agencyId && (
                    <p className="text-[11px] text-red-600 mt-1">{editErrors.agencyId.message}</p>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
                >
                  {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Reset User Password</h3>
                <p className="text-[11px] font-mono text-slate-500">{resetTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handlePwd((vals) =>
                resetPwdMutation.mutate({ id: resetTarget.id, password: vals.password }),
              )}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  {...regPwd('password')}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {pwdErrors.password && (
                  <p className="text-[11px] text-red-600 mt-1">{pwdErrors.password.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  {...regPwd('confirmPassword')}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {pwdErrors.confirmPassword && (
                  <p className="text-[11px] text-red-600 mt-1">
                    {pwdErrors.confirmPassword.message}
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetPwdMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
                >
                  {resetPwdMutation.isPending ? 'Updating...' : 'Set Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Remove User Account</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Are you sure you want to permanently remove{' '}
                <span className="font-semibold text-slate-900">{deleteTarget.fullName}</span> (
                <span className="font-mono">{deleteTarget.email}</span>)? Their active tokens will
                be revoked immediately.
              </p>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(deleteTarget.id)}
                  className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap"
                >
                  {deleteMutation.isPending ? 'Removing...' : 'Remove User'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
