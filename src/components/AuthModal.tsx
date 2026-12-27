import { useEffect, useState, type FormEvent } from 'react';
import { X, LogOut, ShieldCheck, Pencil } from 'lucide-react';
import { api } from '../api';
import { ALLERGEN_LABELS, type UserProfile } from '../types';
import { formatMoney } from '../utils/dietary';

interface AuthModalProps {
  isOpen: boolean;
  user: UserProfile | null;
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
  onUserUpdated?: (user: UserProfile) => void;
  onSignedOut: () => void;
  onOpenAllergens: () => void;
}

export function AuthModal({
  isOpen,
  user,
  onClose,
  onAuthenticated,
  onUserUpdated,
  onSignedOut,
  onOpenAllergens,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [defaultAddress, setDefaultAddress] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editBudget, setEditBudget] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user && isOpen) {
      setEditName(user.name);
      setEditPhone(user.phone);
      setEditAddress(user.defaultAddress);
      setEditBudget(user.maxBudgetInr ? String(user.maxBudgetInr) : '');
      setEditingProfile(false);
      setError('');
    }
  }, [user, isOpen]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const loggedIn = await api.login({ email, password });
        onAuthenticated(loggedIn);
      } else {
        const created = await api.signup({
          name,
          email,
          password,
          phone,
          defaultAddress,
        });
        onAuthenticated(created);
      }
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    setSubmitting(true);
    try {
      await api.logout();
      onSignedOut();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError('');
    setSubmitting(true);
    try {
      const budgetTrimmed = editBudget.trim();
      const parsedBudget =
        budgetTrimmed === '' ? null : Math.max(0, Math.round(Number(budgetTrimmed)));
      const { user: updated } = await api.updatePreferences({
        name: editName.trim() || user.name,
        phone: editPhone.trim(),
        defaultAddress: editAddress.trim(),
        maxBudgetInr:
          parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
            ? parsedBudget
            : null,
      });
      onUserUpdated?.(updated);
      setEditingProfile(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface rounded-xl border border-line p-6 sm:p-8 shadow-xl animate-panel-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h2 id="auth-modal-title" className="font-serif text-2xl font-semibold text-ink">
              {user ? 'Your Account' : mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create your account'}
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              {user
                ? 'Your saved delivery details and allergen preferences.'
                : 'Save your allergen protection profile, cart, and order tracking.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {user ? (
          <div className="space-y-5">
            {editingProfile ? (
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div>
                  <label htmlFor="profile-name" className="block text-xs font-medium text-ink mb-1">
                    Full name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>
                <div>
                  <label htmlFor="profile-phone" className="block text-xs font-medium text-ink mb-1">
                    Phone number
                  </label>
                  <input
                    id="profile-phone"
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>
                <div>
                  <label htmlFor="profile-address" className="block text-xs font-medium text-ink mb-1">
                    Default delivery address
                  </label>
                  <input
                    id="profile-address"
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    placeholder="Street, apartment, landmark"
                    className="w-full px-3 py-2 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>
                <div>
                  <label htmlFor="profile-budget" className="block text-xs font-medium text-ink mb-1">
                    Per-order budget cap in ₹ (optional)
                  </label>
                  <input
                    id="profile-budget"
                    type="number"
                    min={0}
                    step={50}
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    placeholder="e.g. 1200"
                    className="w-full px-3 py-2 rounded-lg border border-line bg-surface text-sm text-ink font-mono focus:outline-none focus:border-forest"
                  />
                </div>
                {error && (
                  <p role="alert" className="text-xs text-amber-warn bg-amber-soft px-3 py-2 rounded-lg">
                    {error}
                  </p>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? 'Saving...' : 'Save profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProfile(false);
                      setError('');
                    }}
                    className="py-2.5 px-4 rounded-lg border border-line text-sm font-medium text-ink hover:bg-canvas transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="border border-line rounded-lg p-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Name</span>
                    <span className="font-medium text-ink">{user.name}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Email</span>
                    <span className="font-medium text-ink truncate">{user.email}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Phone</span>
                    <span className="font-medium text-ink">{user.phone || 'Not set'}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Address</span>
                    <span className="font-medium text-ink text-right">{user.defaultAddress || 'Not set'}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Budget cap</span>
                    <span className="font-medium text-ink font-mono tabular-nums">
                      {user.maxBudgetInr ? formatMoney(user.maxBudgetInr) : 'No cap'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Dietary mode</span>
                    <span className="font-medium text-ink capitalize">{user.dietaryPreference}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-ink-muted">Protected allergens</span>
                    <span className="font-medium text-ink text-right">
                      {user.allergens.length
                        ? user.allergens.map((a) => ALLERGEN_LABELS[a]).join(', ')
                        : 'None set'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingProfile(true)}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-line text-sm font-medium text-ink hover:bg-canvas transition-colors cursor-pointer"
                  >
                    <Pencil className="w-4 h-4 text-forest" aria-hidden="true" />
                    Edit profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAllergens();
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg border border-line text-sm font-medium text-ink hover:bg-canvas transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-forest" aria-hidden="true" />
                    Allergens
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-ink text-white text-sm font-medium hover:bg-ink/90 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 p-1 bg-canvas rounded-lg border border-line mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'signup' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-medium text-ink mb-1">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Meera Sharma"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium text-ink mb-1">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium text-ink mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                />
              </div>

              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auth-phone" className="block text-sm font-medium text-ink mb-1">
                      Phone (optional)
                    </label>
                    <input
                      id="auth-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 555 010 2030"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-address" className="block text-sm font-medium text-ink mb-1">
                      Address (optional)
                    </label>
                    <input
                      id="auth-address"
                      type="text"
                      value={defaultAddress}
                      onChange={(e) => setDefaultAddress(e.target.value)}
                      placeholder="42 Park Avenue"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-forest"
                    />
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="text-sm text-amber-warn bg-amber-soft px-3 py-2 rounded-lg">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
