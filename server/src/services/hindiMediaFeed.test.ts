import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHindiDayNumber,
  parseFiresideRss,
  parseYouTubeAtom,
} from './hindiMediaFeed.js';

describe('hindiMediaFeed parsers', () => {
  it('extracts ASCII and Devanagari day numbers and ignores non-day titles', () => {
    assert.equal(extractHindiDayNumber('दिन 1: आरंभ - The Bible in a Year हिन्दी'), 1);
    assert.equal(extractHindiDayNumber('दिन १२: परीक्षा - BIY Hindi'), 12);
    assert.equal(extractHindiDayNumber('Day 365: End'), 365);
    assert.equal(extractHindiDayNumber('दिन 0: Invalid'), null);
    assert.equal(extractHindiDayNumber('दिन 366: Invalid'), null);
    assert.equal(extractHindiDayNumber('Bible in a Year हिन्दी पॉडकास्ट का ट्रेलर सुनें।'), null);
    assert.equal(extractHindiDayNumber('प्रारंभिक विश्व (Early World) चर्चा'), null);
  });

  it('parses Fireside RSS items and skips unsafe URLs or non-day items', () => {
    const xml = `
      <rss><channel>
        <item>
          <title><![CDATA[दिन 2: पतन - The Bible in a Year हिन्दी]]></title>
          <link>https://biyhindi.fireside.fm/4</link>
          <enclosure url="https://aphid.fireside.fm/audio/day2.mp3?a=1&amp;b=2" type="audio/mpeg" />
        </item>
        <item>
          <title>दिन 3: insecure</title>
          <link>http://example.com/3</link>
          <enclosure url="http://example.com/3.mp3" type="audio/mpeg" />
        </item>
        <item>
          <title>Trailer episode</title>
          <link>https://biyhindi.fireside.fm/2</link>
          <enclosure url="https://aphid.fireside.fm/trailer.mp3" type="audio/mpeg" />
        </item>
      </channel></rss>
    `;
    const parsed = parseFiresideRss(xml);
    assert.equal(parsed.length, 1);
    assert.deepEqual(parsed[0], {
      day: 2,
      audioUrl: 'https://aphid.fireside.fm/audio/day2.mp3?a=1&b=2',
      episodeUrl: 'https://biyhindi.fireside.fm/4',
      title: 'दिन 2: पतन - The Bible in a Year हिन्दी',
    });
  });

  it('parses YouTube Atom entries and validates video IDs', () => {
    const xml = `
      <feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
        <entry>
          <yt:videoId>8zfj088flh0</yt:videoId>
          <title>दिन 2: पतन - The Bible in a Year हिन्दी</title>
        </entry>
        <entry>
          <yt:videoId>bad-id</yt:videoId>
          <title>दिन 3: bad id</title>
        </entry>
        <entry>
          <yt:videoId>qnh-BBZtdJU</yt:videoId>
          <title>प्रारंभिक विश्व (Early World) चर्चा</title>
        </entry>
      </feed>
    `;
    const parsed = parseYouTubeAtom(xml);
    assert.equal(parsed.length, 1);
    assert.deepEqual(parsed[0], {
      day: 2,
      youtubeId: '8zfj088flh0',
      youtubeUrl: 'https://www.youtube.com/watch?v=8zfj088flh0',
      title: 'दिन 2: पतन - The Bible in a Year हिन्दी',
    });
  });
});
