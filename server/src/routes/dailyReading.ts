import { Router, Request, Response } from 'express';
import { getDailyReading } from '../services/dailyReading.js';

const router = Router();

function send(res: Response, requestedDay: number | null) {
  try {
    const data = getDailyReading(requestedDay);
    if (!data) {
      return res.status(404).json({ error: 'Day not found' });
    }
    // Day-specific responses can be cached for a while; today's reading changes at midnight.
    res.set('Cache-Control', requestedDay ? 'public, max-age=86400' : 'public, max-age=300');
    return res.json(data);
  } catch (err) {
    console.error('Failed to load daily reading', err);
    return res.status(500).json({ error: 'Failed to load daily reading' });
  }
}

// Public: today's Bible in a Year reading (Day 1 preview before Jan 1, 2027)
router.get('/daily-reading', (_req: Request, res: Response) => send(res, null));

// Public: a specific plan day (1-365)
router.get('/daily-reading/:day', (req: Request, res: Response) => {
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 1 || day > 365) {
    return res.status(400).json({ error: 'Day must be between 1 and 365' });
  }
  return send(res, day);
});

export default router;
