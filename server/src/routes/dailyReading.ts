import { Router, Request, Response } from 'express';
import { getDailyReading, getScheduleTitles, resolveTimeZone } from '../services/dailyReading.js';

const router = Router();

function send(req: Request, res: Response, requestedDay: number | null) {
  try {
    const data = getDailyReading(requestedDay, new Date(), resolveTimeZone(req.query.tz));
    if (!data) {
      return res.status(404).json({ error: 'Day not found' });
    }
    // Every response carries today's day/date, which changes at midnight, so always revalidate.
    res.set('Cache-Control', 'no-cache');
    return res.json(data);
  } catch (err) {
    console.error('Failed to load daily reading', err);
    return res.status(500).json({ error: 'Failed to load daily reading' });
  }
}

// Public: short titles for every plan day, so apps can label scheduled local reminders in one request
router.get('/daily-reading/schedule-titles', (_req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'public, max-age=86400');
    return res.json({ titles: getScheduleTitles() });
  } catch (err) {
    console.error('Failed to load reading titles', err);
    return res.status(500).json({ error: 'Failed to load reading titles' });
  }
});

// Public: today's Bible in a Year reading (Day 1 preview before Jan 1, 2027)
// Optional ?tz=<IANA time zone>: "today" follows that zone's calendar date (device midnight). Defaults to America/New_York.
router.get('/daily-reading', (req: Request, res: Response) => send(req, res, null));

// Public: a specific plan day (1-365)
router.get('/daily-reading/:day', (req: Request, res: Response) => {
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 1 || day > 365) {
    return res.status(400).json({ error: 'Day must be between 1 and 365' });
  }
  return send(req, res, day);
});

export default router;
