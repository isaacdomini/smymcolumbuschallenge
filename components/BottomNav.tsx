import React from 'react';

interface BottomNavProps {
  locationPath: string;
  navigate: (path: string) => void;
}

const MORE_PREFIXES = ['/more', '/profile', '/support', '/privacy', '/admin', '/groups', '/request-deletion'];
const CHALLENGES_PREFIXES = ['/challenges', '/game', '/history', '/message-viewer'];
const SAVED_PREFIXES = ['/saved-verses'];

function isPathMatch(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

const ReadingsIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2.2 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z" />
    <path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z" />
  </svg>
);

const ChallengesIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2.2 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </svg>
);

const SavedIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2.2 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
  </svg>
);

const MoreIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="22"
    height="22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2.2 : 1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="4" y1="7" x2="20" y2="7" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="17" x2="20" y2="17" />
  </svg>
);

const BottomNav: React.FC<BottomNavProps> = ({ locationPath, navigate }) => {
  const pathname = locationPath.split(/[?#]/)[0] || '/';
  const isMore = MORE_PREFIXES.some((prefix) => isPathMatch(pathname, prefix));
  const isChallenges = CHALLENGES_PREFIXES.some((prefix) => isPathMatch(pathname, prefix));
  const isSaved = SAVED_PREFIXES.some((prefix) => isPathMatch(pathname, prefix));
  const isReadings = !isMore && !isChallenges && !isSaved;

  const tabs = [
    {
      id: 'readings',
      label: 'Readings',
      path: '/',
      active: isReadings,
      icon: <ReadingsIcon active={isReadings} />,
    },
    {
      id: 'challenges',
      label: 'Challenges',
      path: '/challenges',
      active: isChallenges,
      icon: <ChallengesIcon active={isChallenges} />,
    },
    {
      id: 'saved',
      label: 'Saved',
      path: '/saved-verses',
      active: isSaved,
      icon: <SavedIcon active={isSaved} />,
    },
    {
      id: 'more',
      label: 'More',
      path: '/more',
      active: isMore,
      icon: <MoreIcon active={isMore} />,
    },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="selah-bottom-nav fixed bottom-0 left-0 right-0 z-30 border-t border-gray-700 bg-gray-800/95 backdrop-blur"
    >
      <div className="selah-bottom-nav-inner mx-auto flex max-w-2xl items-stretch justify-around px-1 sm:px-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => navigate(tab.path)}
            aria-current={tab.active ? 'page' : undefined}
            className={`selah-bottom-nav-item flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 py-2 text-[11px] font-semibold leading-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 focus-visible:ring-inset ${
              tab.active ? 'is-active text-yellow-400' : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <span className="selah-bottom-nav-icon flex items-center justify-center">
              {tab.icon}
            </span>
            <span className="selah-bottom-nav-label whitespace-nowrap">{tab.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
};

export default BottomNav;
