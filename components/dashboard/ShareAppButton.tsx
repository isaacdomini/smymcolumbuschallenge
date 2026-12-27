import React, { useEffect, useRef, useState } from 'react';

export const APP_SHARE_URL = 'https://smymgame.tesarsoft.com';
const SHARE_TITLE = 'Selah — Daily Christian Challenges';
const SHARE_TEXT = 'Read the Bible in a Year with me on Selah!';

/** Shares the Selah app link with the native share sheet, or copies it when sharing isn't available. */
const ShareAppButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const showCopied = () => {
    setCopied(true);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(APP_SHARE_URL);
      showCopied();
    } catch {
      // Clipboard can be blocked; show the link so it can be copied by hand.
      window.prompt('Copy this link to share Selah:', APP_SHARE_URL);
    }
  };

  const handleShare = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: APP_SHARE_URL });
      } catch (err: any) {
        // Closing the share sheet rejects with AbortError; that's not an error.
        if (err?.name === 'AbortError') return;
        await copyLink();
      }
      return;
    }
    await copyLink();
  };

  return (
    <button
      type="button"
      onClick={handleShare}
      className={`inline-flex items-center justify-center gap-2 border border-yellow-500/50 text-yellow-400 hover:bg-yellow-500/10 font-bold py-2.5 px-5 rounded-lg transition-colors ${className}`}
      aria-live="polite"
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="18" cy="5" r="3"></circle>
        <circle cx="6" cy="12" r="3"></circle>
        <circle cx="18" cy="19" r="3"></circle>
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
      </svg>
      {copied ? 'Link copied!' : 'Share App'}
    </button>
  );
};

export default ShareAppButton;
