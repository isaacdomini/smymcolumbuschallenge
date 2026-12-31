import { Router, Request, Response } from 'express';
import { authenticateToken } from '../middleware/auth.js';
import {
  deleteSavedVerse,
  listSavedVerses,
  mergeSavedVerses,
  upsertSavedVerse,
  validateSavedVerseInput,
} from '../services/savedVerses.js';

const router = Router();

const MAX_MERGE_BATCH = 500;

router.get('/bible-reading/bookmarks', authenticateToken, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    let dayFilter: number | undefined;
    if (req.query.day !== undefined && req.query.day !== '') {
      const parsed = Number(req.query.day);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
        return res.status(400).json({ error: 'day must be an integer between 1 and 365' });
      }
      dayFilter = parsed;
    }
    const bookmarks = await listSavedVerses(userId, dayFilter);
    res.set('Cache-Control', 'private, no-cache');
    return res.json({ bookmarks });
  } catch (err) {
    console.error('List saved verses error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/bible-reading/bookmarks', authenticateToken, async (req: Request, res: Response) => {
  try {
    const input = validateSavedVerseInput(req.body);
    if (!input) {
      return res.status(400).json({ error: 'Invalid saved verse payload' });
    }
    const { bookmark, created } = await upsertSavedVerse(req.user!.id, input);
    return res.status(created ? 201 : 200).json({ bookmark, created });
  } catch (err) {
    console.error('Save verse error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/bible-reading/bookmarks/merge', authenticateToken, async (req: Request, res: Response) => {
  try {
    const rawList = req.body?.bookmarks;
    if (!Array.isArray(rawList)) {
      return res.status(400).json({ error: 'bookmarks must be an array' });
    }
    const valid = rawList
      .slice(0, MAX_MERGE_BATCH)
      .map(validateSavedVerseInput)
      .filter((item): item is NonNullable<typeof item> => item !== null);
    const { bookmarks, mergedCount } = await mergeSavedVerses(req.user!.id, valid);
    return res.json({ bookmarks, mergedCount });
  } catch (err) {
    console.error('Merge saved verses error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/bible-reading/bookmarks/:id', authenticateToken, async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid bookmark id' });
    }
    const deleted = await deleteSavedVerse(req.user!.id, id);
    if (!deleted) {
      return res.status(404).json({ error: 'Bookmark not found' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete saved verse error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
