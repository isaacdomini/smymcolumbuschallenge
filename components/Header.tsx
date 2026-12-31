import React, { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { usePushNotifications } from '../hooks/usePushNotifications';
import AuthModal from './auth/AuthModal';
import GroupSelector from './GroupSelector';
import { HeaderQuickControls } from './dashboard/ReadingDisplayControls';
import Tooltip from './ui/Tooltip';
import { storage } from '../utils/storage';
import { Capacitor } from '@capacitor/core';

interface HeaderProps {
    challengeName?: string;
    onLogoClick?: () => void;
    navigate: (path: string) => void;
}

const Header: React.FC<HeaderProps> = ({ challengeName, onLogoClick, navigate }) => {
    const { user } = useAuth();
    const [isAuthModalOpen, setAuthModalOpen] = useState(false);
    const { isSupported, isSubscribed, notificationPermission, subscribeToPush } = usePushNotifications();
    const [showPushPopup, setShowPushPopup] = useState(false);

    useEffect(() => {
        // Show popup if:
        // 1. User is logged in
        // 2. Notifications are supported
        // 3. Permission is 'default' (not yet granted or denied)
        // 4. User hasn't seen/dismissed it on this device yet
        // Guests on web get the same opt-in popup; native apps ask for permission on launch.
        const canOfferOptIn = !!user || !Capacitor.isNativePlatform();
        if (canOfferOptIn && isSupported && notificationPermission === 'default') {
            (async () => {
                const hasSeenPopup = await storage.get('seen-push-popup');
                if (!hasSeenPopup) {
                    const timer = setTimeout(() => setShowPushPopup(true), 1000);
                    return () => clearTimeout(timer);
                }
            })();
        } else {
            setShowPushPopup(false);
        }
    }, [user, isSupported, notificationPermission]);

    const handleDismissPopup = () => {
        setShowPushPopup(false);
        storage.set('seen-push-popup', 'true');
    };

    const handleSubscribeClicked = () => {
        handleDismissPopup(); // Dismiss popup if they click the bell
        subscribeToPush();
    };

    return (
        <>
            <header className="selah-header bg-gray-800 shadow-md relative z-20 pt-safe-top">
                <div className="container mx-auto px-2.5 sm:px-4 py-2.5 sm:py-3 flex justify-between items-center gap-1.5 sm:gap-3">
                    <div
                        onClick={() => { navigate('/'); onLogoClick?.(); }}
                        className="flex items-center space-x-1.5 sm:space-x-3 cursor-pointer group min-w-0"
                    >
                        <img src="/icons/selah-mark.png" alt="" width={40} height={40} className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl transition-opacity group-hover:opacity-80 shrink-0" />
                        <div className="min-w-0">
                            <h1 className="text-base sm:text-lg md:text-xl font-bold text-yellow-300 group-hover:text-yellow-200 transition-colors leading-tight">Selah</h1>
                            {challengeName && <p className="text-xs text-gray-400 hidden sm:block truncate">{challengeName}</p>}
                        </div>
                    </div>
                    <div className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2.5 shrink-0">
                        <HeaderQuickControls />

                        {user ? (
                            <>
                                {isSupported && !isSubscribed && notificationPermission !== 'denied' && !Capacitor.isNativePlatform() && (
                                    <div className="relative">
                                        <Tooltip text="Enable daily reminders">
                                            <button
                                                onClick={handleSubscribeClicked}
                                                className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-gray-400 hover:text-yellow-400 transition-colors relative"
                                                aria-label="Enable daily reminders"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
                                                    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>
                                                </svg>
                                                {/* Pulsing dot to draw initial attention if popup is showing */}
                                                {showPushPopup && (
                                                    <span className="absolute top-1 right-1 flex h-2.5 w-2.5">
                                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
                                                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-yellow-500"></span>
                                                    </span>
                                                )}
                                            </button>
                                        </Tooltip>
                                        {/* Reminder Popup */}
                                        {showPushPopup && (
                                            <div className="absolute top-full right-0 mt-3 w-60 bg-blue-600 text-white p-3 rounded-lg shadow-xl z-50 animate-fade-in">
                                                {/* Arrow pointing up to bell */}
                                                <div className="absolute top-0 right-3 -mt-2 border-4 border-transparent border-b-blue-600"></div>
                                                <p className="text-sm font-medium mb-2">
                                                    Never miss a daily challenge! Click the bell to enable reminders on this device.
                                                </p>
                                                <button
                                                    onClick={handleDismissPopup}
                                                    className="text-xs text-blue-200 hover:text-white underline transition-colors"
                                                >
                                                    Dismiss
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <GroupSelector navigate={navigate} />
                            </>
                        ) : (
                            <>
                            {isSupported && !isSubscribed && notificationPermission !== 'denied' && !Capacitor.isNativePlatform() && (
                                <div className="relative">
                                    <Tooltip text="Enable notifications">
                                        <button
                                            onClick={handleSubscribeClicked}
                                            className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-gray-400 hover:text-yellow-400 transition-colors relative"
                                            aria-label="Enable notifications"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"></path>
                                                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"></path>
                                            </svg>
                                            {showPushPopup && (
                                                <span className="absolute top-1 right-1 flex h-2.5 w-2.5">
                                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"></span>
                                                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-yellow-500"></span>
                                                </span>
                                            )}
                                        </button>
                                    </Tooltip>
                                    {showPushPopup && (
                                        <div className="absolute top-full right-0 mt-3 w-60 bg-blue-600 text-white p-3 rounded-lg shadow-xl z-50 animate-fade-in">
                                            <div className="absolute top-0 right-3 -mt-2 border-4 border-transparent border-b-blue-600"></div>
                                            <p className="text-sm font-medium mb-2">
                                                Never miss the daily Bible in a Year reading! Click the bell to enable notifications on this device.
                                            </p>
                                            <button
                                                onClick={handleDismissPopup}
                                                className="text-xs text-blue-200 hover:text-white underline transition-colors"
                                            >
                                                Dismiss
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            <button
                                onClick={() => setAuthModalOpen(true)}
                                aria-label="Login or Sign Up"
                                className="selah-btn-primary whitespace-nowrap bg-blue-600 hover:bg-blue-700 text-white font-bold h-8 px-2.5 text-xs sm:h-auto sm:py-2 sm:px-4 sm:text-sm rounded-lg transition-colors"
                            >
                                <span className="min-[420px]:hidden">Log in</span>
                                <span className="hidden min-[420px]:inline">Login / Sign Up</span>
                            </button>
                            </>
                        )}
                    </div>
                </div>
            </header>
            {isAuthModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}
        </>
    );
};

export default Header;