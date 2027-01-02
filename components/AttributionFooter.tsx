import React from 'react';

interface AttributionFooterProps {
  enEpisodeUrl?: string;
  mlEpisodeUrl?: string;
  hiEpisodeUrl?: string;
  esEpisodeUrl?: string;
}

/** Small attribution for the Bible in a Year plan and media, shown on the Bible reading pages. */
const AttributionFooter: React.FC<AttributionFooterProps> = ({ enEpisodeUrl, mlEpisodeUrl, hiEpisodeUrl, esEpisodeUrl }) => (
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
      {hiEpisodeUrl ? (
        <a
          href={hiEpisodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="italic hover:text-gray-300 underline-offset-2 hover:underline"
        >
          The Bible in a Year – हिन्दी (with Fr. Jacob Arimpur)
        </a>
      ) : (
        <span className="italic">The Bible in a Year – हिन्दी (with Fr. Jacob Arimpur)</span>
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
    <p>
      {esEpisodeUrl ? (
        <a
          href={esEpisodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="italic hover:text-gray-300 underline-offset-2 hover:underline"
        >
          La Biblia en un Año (con Fray Sergio Serrano, OP)
        </a>
      ) : (
        <span className="italic">La Biblia en un Año (con Fray Sergio Serrano, OP)</span>
      )}
      {' · Ascension · '}
      <a
        href="https://emendatio.reverdin.eu/bibles/es-torres-amat-1884/"
        target="_blank"
        rel="noopener noreferrer"
        className="hover:text-gray-300 underline-offset-2 hover:underline"
      >
        Torres Amat 1884 (CC0)
      </a>
    </p>
  </footer>
);

export default AttributionFooter;
