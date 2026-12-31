import React, { useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import AuthModal from './auth/AuthModal';
import { FontSizeStepper, ThemeSegmentedControl } from './dashboard/ReadingDisplayControls';

interface MorePageProps {
  navigate: (path: string) => void;
}

interface MenuItemProps {
  label: string;
  description?: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}

const ChevronRight = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0 text-gray-500"
    aria-hidden="true"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

const MenuItem: React.FC<MenuItemProps> = ({ label, description, icon, onClick, danger }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors ${
      danger
        ? 'text-red-400 hover:bg-red-500/10'
        : 'text-gray-100 hover:bg-gray-700/60'
    }`}
  >
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
      danger ? 'bg-red-500/15 text-red-400' : 'bg-gray-700/80 text-yellow-400'
    }`}>
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-semibold">{label}</span>
      {description && <span className="block truncate text-xs text-gray-400">{description}</span>}
    </span>
    {!danger && <ChevronRight />}
  </button>
);

const MorePage: React.FC<MorePageProps> = ({ navigate }) => {
  const { user, logout } = useAuth();
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);

  const initials = (user?.name || user?.email || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const readingAndAppearanceCard = (
    <section className="selah-card space-y-4 rounded-xl border border-gray-700 bg-gray-800 p-4">
      <h2 className="text-sm font-bold uppercase tracking-wide text-gray-400">
        Reading &amp; Appearance
      </h2>
      <div>
        <p className="mb-2 text-sm font-medium text-gray-200">Appearance</p>
        <ThemeSegmentedControl />
      </div>
      <div className="border-t border-gray-700/80 pt-3.5">
        <FontSizeStepper showPreview />
      </div>
    </section>
  );

  const savedVersesItem = (
    <MenuItem
      label="Saved Verses"
      description={user ? 'Your bookmarked verses across devices' : 'Your verses saved on this device'}
      onClick={() => navigate('/saved-verses')}
      icon={
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
      }
    />
  );

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold text-yellow-400">More</h1>

      {readingAndAppearanceCard}

      {user ? (
        <>
          <section className="selah-card flex items-center gap-4 rounded-xl border border-gray-700 bg-gray-800 p-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-yellow-500/20 text-base font-bold text-yellow-300 ring-1 ring-yellow-400/30">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-bold text-white">{user.name}</p>
              <p className="truncate text-sm text-gray-400">{user.email}</p>
            </div>
          </section>

          <section className="selah-card divide-y divide-gray-700/80 overflow-hidden rounded-xl border border-gray-700 bg-gray-800">
            {savedVersesItem}
            <MenuItem
              label="Profile"
              description="Update your name or manage your account"
              onClick={() => navigate('/profile')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              }
            />
            <MenuItem
              label="Passkeys"
              description="Sign in with Face ID, fingerprint, or device PIN"
              onClick={() => navigate('/profile#passkeys')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="7.5" cy="15.5" r="5.5" />
                  <path d="m21 2-9.6 9.6" />
                  <path d="m15.5 7.5 3 3L22 7l-3-3" />
                </svg>
              }
            />
            <MenuItem
              label="Groups"
              description="Browse, join, or switch groups"
              onClick={() => navigate('/groups')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              }
            />
            {user.isAdmin && (
              <MenuItem
                label="Admin Dashboard"
                description="Manage challenges, readings, and users"
                onClick={() => navigate('/admin')}
                icon={
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                  </svg>
                }
              />
            )}
          </section>

          <section className="selah-card divide-y divide-gray-700/80 overflow-hidden rounded-xl border border-gray-700 bg-gray-800">
            <MenuItem
              label="Support"
              description="Get help or report an issue"
              onClick={() => navigate('/support')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              }
            />
            <MenuItem
              label="Privacy Policy"
              onClick={() => navigate('/privacy')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              }
            />
          </section>

          <section className="selah-card overflow-hidden rounded-xl border border-gray-700 bg-gray-800">
            <MenuItem
              label="Logout"
              danger
              onClick={() => {
                logout();
                navigate('/');
              }}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
              }
            />
          </section>
        </>
      ) : (
        <>
          <section className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-5 text-center">
            <h2 className="text-lg font-bold text-white">Welcome to Selah</h2>
            <p className="mt-1 text-sm text-gray-400">
              Sign in or create an account to save your reading streak, track challenges, and join groups.
            </p>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="selah-btn-primary mt-4 w-full rounded-lg bg-blue-600 px-5 py-3 text-base font-bold text-white transition-colors hover:bg-blue-700"
            >
              Login / Sign Up
            </button>
          </section>

          <section className="selah-card divide-y divide-gray-700/80 overflow-hidden rounded-xl border border-gray-700 bg-gray-800">
            {savedVersesItem}
            <MenuItem
              label="Support"
              description="Get help or report an issue"
              onClick={() => navigate('/support')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              }
            />
            <MenuItem
              label="Privacy Policy"
              onClick={() => navigate('/privacy')}
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                </svg>
              }
            />
          </section>
        </>
      )}

      {isAuthModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}
    </div>
  );
};

export default MorePage;
