import React, { useEffect, useState } from 'react';
import ShareAppButton from './ShareAppButton';
import { Lang, readStoredLang } from './bibleReadingShared';

interface BibleReadingAnnouncementProps {
  lang?: Lang;
}

function dateInEastern() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

const BibleReadingAnnouncement: React.FC<BibleReadingAnnouncementProps> = ({ lang: langProp }) => {
  const [today, setToday] = useState(dateInEastern);
  const [storedLang] = useState(readStoredLang);
  const lang = langProp ?? storedLang;

  useEffect(() => {
    const update = () => setToday(dateInEastern());
    const timer = window.setInterval(update, 60 * 1000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, []);

  const started = today >= '2027-01-01';
  const ml = lang === 'ml';
  const hi = lang === 'hi';
  const es = lang === 'es';

  return (
    <section
      lang={lang}
      aria-label="Bible in a Year announcement"
      className="p-4 sm:p-5 bg-gray-800 border border-yellow-500/40 rounded-lg shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left"
    >
      <div>
        <h2 className="text-lg font-bold text-yellow-400">
          {ml ? 'ഒരു വർഷം കൊണ്ട് ബൈബിൾ വായിക്കാം' : hi ? 'हमारे साथ एक वर्ष में बाइबिल पढ़ें' : es ? 'Lee la Biblia en un Año con nosotros' : 'Read the Bible in a Year with us'}
        </h2>
        <p className="mt-1 text-sm sm:text-base text-gray-200">
          {ml
            ? (started
              ? 'ദിവസേനയുള്ള ബൈബിൾ വായന ജനുവരി 1-ന് ആരംഭിച്ചു. '
              : 'ദിവസേനയുള്ള ബൈബിൾ വായന ജനുവരി 1-ന് ആരംഭിക്കും. ')
            : hi
              ? (started
                ? 'दैनिक बाइबिल पाठ 1 जनवरी को शुरू हो चुके हैं। '
                : 'दैनिक बाइबिल पाठ 1 जनवरी से शुरू होंगे। ')
              : es
                ? (started
                  ? 'Las lecturas diarias comenzaron el 1 de enero. '
                  : 'Las lecturas diarias comienzan el 1 de enero. ')
                : (started
                  ? 'Daily Bible readings started on January 1. '
                  : 'Daily Bible readings start on January 1. ')}
          {ml
            ? 'ഞങ്ങളോടൊപ്പം എല്ലാ ദിവസവും വായിക്കുക, ഈ ആപ്പ് എല്ലാവരുമായും പങ്കിടുക.'
            : hi
              ? 'हर दिन हमारे साथ पढ़ें और Selah को सभी के साथ साझा करें!'
              : es
                ? 'Acompáñanos cada día y comparte Selah con todos.'
                : 'Follow along with us every day, and share Selah with everyone you know!'}
        </p>
      </div>
      <div className="shrink-0">
        <ShareAppButton className="w-full sm:w-auto" />
      </div>
    </section>
  );
};

export default BibleReadingAnnouncement;
