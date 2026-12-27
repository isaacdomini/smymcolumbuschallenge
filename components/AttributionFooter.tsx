import React from 'react';

/** Small attribution for the Bible in a Year plan and media, shown at the bottom of every page. */
const AttributionFooter: React.FC = () => (
  <footer className="container mx-auto px-4 pb-6 pt-2 text-center text-[11px] leading-relaxed text-gray-500 pb-safe-bottom">
    <p>
      <span className="italic">The Bible in a Year (with Fr. Mike Schmitz)</span>
      {' · Ascension'}
    </p>
    <p>
      <span className="italic">The Bible in a Year – Malayalam (with Fr. Daniel Poovannathil)</span>
      {' · '}
      <a
        href="https://www.biyindia.com"
        target="_blank"
        rel="noopener noreferrer"
        className="hover:text-gray-300 underline-offset-2 hover:underline"
      >
        BIY India
      </a>
    </p>
  </footer>
);

export default AttributionFooter;
