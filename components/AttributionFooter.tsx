import React from 'react';

interface AttributionFooterProps {
  enEpisodeUrl?: string;
  mlEpisodeUrl?: string;
}

/** Small attribution for the Bible in a Year plan and media, shown on the Bible reading pages. */
const AttributionFooter: React.FC<AttributionFooterProps> = ({ enEpisodeUrl, mlEpisodeUrl }) => (
  <footer className="px-4 pb-2 pt-2 text-center text-[11px] leading-relaxed text-gray-500">
    <p>
      {enEpisodeUrl ? (
        <a
          href={enEpisodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="italic hover:text-gray-300 underline-offset-2 hover:underline"
        >
          The Bible in a Year (with Fr. Mike Schmitz)
        </a>
      ) : (
        <span className="italic">The Bible in a Year (with Fr. Mike Schmitz)</span>
      )}
      {' · Ascension'}
    </p>
    <p>
      {mlEpisodeUrl ? (
        <a
          href={mlEpisodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="italic hover:text-gray-300 underline-offset-2 hover:underline"
        >
          The Bible in a Year – Malayalam (with Fr. Daniel Poovannathil)
        </a>
      ) : (
        <span className="italic">The Bible in a Year – Malayalam (with Fr. Daniel Poovannathil)</span>
      )}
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
    <p>
      <span className="italic">Hindi Bible (Catholic Edition)</span>
      {' · '}
      <a
        href="https://www.jayesu.com/HindiBible/mainpage.htm"
        target="_blank"
        rel="noopener noreferrer"
        className="hover:text-gray-300 underline-offset-2 hover:underline"
      >
        jayesu.com
      </a>
    </p>
  </footer>
);

export default AttributionFooter;
