import { Router, Request, Response } from 'express';
import pool from '../db/pool.js';
import { requireAdmin } from '../middleware/auth.js';
import { generateDailyMessage, generateGameSuggestion } from '../services/ollama.js';
import { sendBatchPushNotification, sendPushToAudienceWithResult, PushAudience } from '../services/push.js';
import { runDailyReflectionReminderJob } from '../services/reflectionReminder.js';
import { runDailyReminderJob, runDailyMessageGeneration } from '../scheduler.js';

const router = Router();

// Apply admin requirement to all routes in this router
router.use(requireAdmin);

// Get dashboard stats
router.get('/stats', async (req: Request, res: Response) => {
    try {
        const [users, playsToday, totalPlays, upcomingGames] = await Promise.all([
            pool.query('SELECT COUNT(*) FROM users'),
            pool.query('SELECT COUNT(*) FROM game_submissions WHERE DATE(completed_at) = CURRENT_DATE'),
            pool.query('SELECT COUNT(*) FROM game_submissions'),
            pool.query('SELECT COUNT(*) FROM games WHERE date > CURRENT_DATE')
        ]);

        res.json({
            totalUsers: parseInt(users.rows[0].count),
            playsToday: parseInt(playsToday.rows[0].count),
            totalPlays: parseInt(totalPlays.rows[0].count),
            upcomingGames: parseInt(upcomingGames.rows[0].count)
        });
    } catch (error) {
        console.error('Error fetching admin stats:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- USERS ---

router.get('/users', async (req: Request, res: Response) => {
    try {
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;

        const result = await pool.query(
            'SELECT id, name, email, is_verified, is_admin, created_at FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2',
            [limit, offset]
        );

        // Map snake_case DB to camelCase for frontend
        const users = result.rows.map(row => ({
            id: row.id,
            name: row.name,
            email: row.email,
            isVerified: row.is_verified,
            isAdmin: row.is_admin,
            createdAt: row.created_at
        }));

        res.json(users);
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update user (e.g. promote to admin, verify)
router.put('/users/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { isAdmin, isVerified } = req.body;

        // Dynamic query building based on what's provided
        const fields = [];
        const values = [];
        let idx = 1;

        if (isAdmin !== undefined) {
            fields.push(`is_admin = $${idx++}`);
            values.push(isAdmin);
        }
        if (isVerified !== undefined) {
            fields.push(`is_verified = $${idx++}`);
            values.push(isVerified);
        }

        if (fields.length === 0) {
            return res.status(400).json({ error: 'No fields to update' });
        }

        values.push(id);
        const result = await pool.query(
            `UPDATE users SET ${fields.join(', ')} WHERE id = $${idx}`,
            values
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ message: 'User updated successfully' });
    } catch (error) {
        console.error('Error updating user:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete user (admin only)
router.delete('/users/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        // Delete related data first (cascading delete)
        await pool.query('DELETE FROM game_submissions WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM game_progress WHERE user_id = $1', [id]);

        // Delete the user
        const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING *', [id]);

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        console.error('Error deleting user:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- LOGS ---

router.get('/logs', async (req: Request, res: Response) => {
    try {
        const limit = parseInt(req.query.limit as string) || 100;
        const offset = parseInt(req.query.offset as string) || 0;

        const result = await pool.query(
            'SELECT * FROM visit_logs ORDER BY created_at DESC LIMIT $1 OFFSET $2',
            [limit, offset]
        );

        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching logs:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- SUBMISSIONS ---

router.get('/submissions', async (req: Request, res: Response) => {
    try {
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;
        const gameId = req.query.gameId as string;
        const gameType = req.query.gameType as string;
        const userId = req.query.userId as string;

        let query = `
            SELECT gs.*, u.name as user_name, u.email as user_email, g.type as game_type, g.date as game_date 
            FROM game_submissions gs
            LEFT JOIN users u ON gs.user_id = u.id
            LEFT JOIN games g ON gs.game_id = g.id
        `;
        const params: any[] = [];
        const conditions: string[] = [];

        if (gameId) {
            conditions.push(`gs.game_id = $${params.length + 1}`);
            params.push(gameId);
        }
        if (gameType && gameType !== 'all') {
            conditions.push(`g.type = $${params.length + 1}`);
            params.push(gameType);
        }
        if (userId) {
            conditions.push(`gs.user_id = $${params.length + 1}`);
            params.push(userId);
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        query += ` ORDER BY gs.completed_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
        params.push(limit, offset);

        const result = await pool.query(query, params);

        // Count total for pagination
        let countQuery = `
            SELECT COUNT(*) 
            FROM game_submissions gs
            LEFT JOIN games g ON gs.game_id = g.id
        `;
        if (conditions.length > 0) {
            countQuery += ' WHERE ' + conditions.join(' AND ');
        }
        // Reuse params for count, omitting limit/offset which are last 2
        const countResult = await pool.query(countQuery, params.slice(0, -2));

        res.json({
            submissions: result.rows.map(row => ({
                id: row.id,
                userId: row.user_id,
                userName: row.user_name,
                userEmail: row.user_email,
                gameId: row.game_id,
                gameType: row.game_type,
                gameDate: row.game_date,
                score: row.score,
                timeTaken: row.time_taken,
                mistakes: row.mistakes,
                completedAt: row.completed_at,
                submissionData: row.submission_data
            })),
            total: parseInt(countResult.rows[0].count)
        });
    } catch (error) {
        console.error('Error fetching submissions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- GAMES ---

// Create a new game
router.post('/games', async (req: Request, res: Response) => {
    try {
        const { challengeId, date, type, data } = req.body;

        if (!challengeId || !date || !type || !data) {
            return res.status(400).json({ error: 'Missing required game fields' });
        }

        // Use timestamp to allow multiple games of same type on same day
        const gameId = `game-${type}-${date}-${Date.now()}`;

        await pool.query(
            `INSERT INTO games (id, challenge_id, date, type, data) 
             VALUES ($1, $2, $3, $4, $5) 
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, type = EXCLUDED.type, challenge_id = EXCLUDED.challenge_id`,
            [gameId, challengeId, date, type, JSON.stringify(data)]
        );

        res.json({ message: 'Game created successfully', gameId });
    } catch (error) {
        console.error('Error creating game:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get games for a challenge
router.get('/games', async (req: Request, res: Response) => {
    try {
        const { challengeId } = req.query;
        if (!challengeId) {
            return res.status(400).json({ error: 'Missing challengeId parameter' });
        }

        const result = await pool.query('SELECT * FROM games WHERE challenge_id = $1 ORDER BY date ASC', [challengeId]);
        res.json(result.rows.map(row => ({
            id: row.id,
            challengeId: row.challenge_id,
            date: row.date,
            type: row.type,
            data: row.data
        })));
    } catch (error) {
        console.error('Error fetching games:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get a single game
router.get('/games/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const result = await pool.query('SELECT * FROM games WHERE id = $1', [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Game not found' });
        }

        const row = result.rows[0];
        res.json({
            id: row.id,
            challengeId: row.challenge_id,
            date: row.date,
            type: row.type,
            data: row.data
        });
    } catch (error) {
        console.error('Error fetching game:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a game
router.delete('/games/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const cascade = req.query.cascade === 'true';

        // 1. Get game details first to check date
        const gameResult = await pool.query('SELECT date FROM games WHERE id = $1', [id]);
        if (gameResult.rows.length === 0) {
            return res.status(404).json({ error: 'Game not found' });
        }
        const game = gameResult.rows[0];

        // Check if game is in the future (compare dates only, ignoring time component if stored as timestamp)
        // Game dates are stored as ISO strings typically.
        // Let's rely on simple string comparison or Date object comparison.
        const gameDate = new Date(game.date);
        const now = new Date();
        // Reset time components to compare just the date, assuming game.date might be yyyy-mm-dd
        // Actually game.date in DB is often full timestamp.
        // If game date > now, it's a future game.
        const isFutureGame = gameDate > now;

        // 2. Check dependencies if NOT cascading AND NOT a future game
        if (!cascade && !isFutureGame) {
            const [submissions, progress] = await Promise.all([
                pool.query('SELECT COUNT(*) FROM game_submissions WHERE game_id = $1', [id]),
                pool.query('SELECT COUNT(*) FROM game_progress WHERE game_id = $1', [id])
            ]);

            const subCount = parseInt(submissions.rows[0].count);
            const progCount = parseInt(progress.rows[0].count);

            if (subCount > 0 || progCount > 0) {
                return res.status(409).json({
                    error: 'Dependencies exist',
                    details: {
                        submissions: subCount,
                        progress: progCount
                    },
                    message: `This game has ${subCount} submissions and ${progCount} active players.`
                });
            }
        }

        // 3. Perform Delete (Cascading if needed or if no dependencies found)
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            // Delete dependencies
            await client.query('DELETE FROM game_submissions WHERE game_id = $1', [id]);
            await client.query('DELETE FROM game_progress WHERE game_id = $1', [id]);

            // Delete the game
            await client.query('DELETE FROM games WHERE id = $1', [id]);

            await client.query('COMMIT');
            res.json({ message: 'Game deleted successfully' });
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }

    } catch (error) {
        console.error('Error deleting game:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- CHALLENGES ---

// Get all challenges (optionally filter by group)
router.get('/challenges', async (req: Request, res: Response) => {
    try {
        const groupId = req.query.groupId as string;
        let query = 'SELECT * FROM challenges';
        const params: any[] = [];

        if (groupId && groupId !== 'all') {
            query += ' WHERE group_id = $1';
            params.push(groupId);
        }

        query += ' ORDER BY start_date DESC';

        const result = await pool.query(query, params);
        res.json(result.rows.map(row => ({
            id: row.id,
            name: row.name,
            startDate: row.start_date,
            endDate: row.end_date,
            groupId: row.group_id,
            wordBank: row.word_bank || []
        })));
    } catch (error) {
        console.error('Error fetching challenges:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Create a challenge
router.post('/challenges', async (req: Request, res: Response) => {
    try {
        const { id, name, startDate, endDate, groupId = 'default' } = req.body;
        if (!id || !name || !startDate || !endDate) {
            return res.status(400).json({ error: 'Missing required challenge fields' });
        }

        await pool.query(
            'INSERT INTO challenges (id, name, start_date, end_date, group_id) VALUES ($1, $2, $3, $4, $5)',
            [id, name, startDate, endDate, groupId]
        );

        res.status(201).json({ message: 'Challenge created successfully', id });
    } catch (error: any) {
        if (error.code === '23505') { // unique_violation
            return res.status(409).json({ error: 'A challenge with this ID already exists.' });
        }
        console.error('Error creating challenge:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update a challenge
router.put('/challenges/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { name, startDate, endDate, groupId } = req.body;

        const result = await pool.query(
            'UPDATE challenges SET name = $1, start_date = $2, end_date = $3, group_id = COALESCE($4, group_id) WHERE id = $5 RETURNING *',
            [name, startDate, endDate, groupId, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Challenge not found' });
        }

        res.json({ message: 'Challenge updated successfully' });
    } catch (error) {
        console.error('Error updating challenge:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a challenge
router.delete('/challenges/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        // Check if games exist for this challenge first
        const gamesResult = await pool.query('SELECT COUNT(*) FROM games WHERE challenge_id = $1', [id]);
        if (parseInt(gamesResult.rows[0].count) > 0) {
            return res.status(409).json({ error: 'Cannot delete challenge because it contains games. Delete the games first.' });
        }

        const result = await pool.query('DELETE FROM challenges WHERE id = $1 RETURNING *', [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Challenge not found' });
        }

        res.json({ message: 'Challenge deleted successfully' });
    } catch (error) {
        console.error('Error deleting challenge:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});



// --- DAILY MESSAGES ---

async function shiftStagedMessages(client: any, date: string, groupId: string): Promise<void> {
    const pendingResult = await client.query(`
        SELECT id FROM staging_daily_messages 
        WHERE date = $1 AND group_id = $2 AND status = 'pending'
    `, [date, groupId]);

    if (pendingResult.rows.length === 0) return;

    const result = await client.query(`
        WITH RECURSIVE dates AS (
            SELECT ($1::date + interval '1 day')::date AS date
            UNION ALL
            SELECT (date + interval '1 day')::date
            FROM dates
            WHERE date < $1::date + interval '365 days'
        )
        SELECT to_char(d.date, 'YYYY-MM-DD') AS date
        FROM dates d
        WHERE NOT EXISTS (
            SELECT 1 FROM daily_messages dm WHERE dm.date = to_char(d.date, 'YYYY-MM-DD') AND dm.group_id = $2
        )
        ORDER BY d.date
        LIMIT 1;
    `, [date, groupId]);
    
    if (result.rows.length > 0) {
        const nextDate = result.rows[0].date;
        const ids = pendingResult.rows.map((r: any) => r.id);
        await client.query(`
            UPDATE staging_daily_messages 
            SET date = $1 
            WHERE id = ANY($2)
        `, [nextDate, ids]);
    }
}

// Get all daily messages (paginated)
router.get('/daily-messages', async (req: Request, res: Response) => {
    try {
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;
        const groupId = req.query.groupId as string;

        let query = 'SELECT * FROM daily_messages';
        const params: any[] = [];

        if (groupId && groupId !== 'all') {
            query += ' WHERE group_id = $1';
            params.push(groupId);
        }

        query += ` ORDER BY date DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
        params.push(limit, offset);

        const result = await pool.query(query, params);

        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching daily messages:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Create or update a daily message
router.post('/daily-messages', async (req: Request, res: Response) => {
    try {
        const { date, content, groupIds = ['default'] } = req.body;

        if (!date || !content) {
            return res.status(400).json({ error: 'Date and content are required' });
        }
        
        // Backwards compatibility if frontend still sends groupId
        const targetGroupIds = req.body.groupId ? [req.body.groupId] : groupIds;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            
            for (const groupId of targetGroupIds) {
                const id = `msg-${date}-${groupId}`;
                await client.query(
                    `INSERT INTO daily_messages (id, date, content, group_id) 
                     VALUES ($1, $2, $3, $4) 
                     ON CONFLICT (date, group_id) DO UPDATE SET content = EXCLUDED.content`,
                    [id, date, content, groupId]
                );
                
                await shiftStagedMessages(client, date, groupId);
            }
            
            await client.query('COMMIT');
            res.json({ message: 'Daily message saved successfully' });
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('Error saving daily message:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a daily message
router.delete('/daily-messages/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const result = await pool.query('DELETE FROM daily_messages WHERE id = $1 RETURNING *', [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Message not found' });
        }

        res.json({ message: 'Daily message deleted successfully' });
    } catch (error) {
        console.error('Error deleting daily message:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});


// --- SUPPORT TICKETS ---

// Get all tickets
router.get('/support/tickets', async (req: Request, res: Response) => {
    try {
        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;
        const status = req.query.status as string;

        let query = 'SELECT * FROM support_tickets';
        const params: any[] = [];

        if (status) {
            query += ' WHERE status = $1';
            params.push(status);
        }

        query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
        params.push(limit, offset);

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching tickets:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add note to ticket
router.post('/support/tickets/:id/notes', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { note, userId } = req.body; // userId of the admin adding the note

        if (!note) {
            return res.status(400).json({ error: 'Note content is required' });
        }

        const noteId = `note-${Date.now()}`;

        await pool.query(
            'INSERT INTO ticket_notes (id, ticket_id, user_id, note) VALUES ($1, $2, $3, $4)',
            [noteId, id, userId, note]
        );

        res.status(201).json({ message: 'Note added successfully', noteId });
    } catch (error) {
        console.error('Error adding ticket note:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update ticket status
router.patch('/support/tickets/:id/status', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        if (!['open', 'resolved', 'closed'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }

        const result = await pool.query(
            'UPDATE support_tickets SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
            [status, id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Ticket not found' });
        }

        res.json({ message: 'Ticket status updated', ticket: result.rows[0] });
    } catch (error) {
        console.error('Error updating ticket status:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- BANNER MESSAGES ---

// Create a banner message
router.post('/banner-messages', async (req: Request, res: Response) => {
    try {
        const { content, type, targetUserIds, expiresAt, linkUrl, linkText, priority } = req.body;

        if (!content || !type) {
            return res.status(400).json({ error: 'Content and type are required' });
        }

        if (type !== 'system' && type !== 'user') {
            return res.status(400).json({ error: 'Type must be "system" or "user"' });
        }

        if (type === 'user' && (!targetUserIds || !Array.isArray(targetUserIds) || targetUserIds.length === 0)) {
            return res.status(400).json({ error: 'Target user IDs array is required for user-specific messages' });
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const result = await client.query(
                'INSERT INTO banner_messages (content, type, expires_at, link_url, link_text, priority) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
                [content, type, expiresAt || null, linkUrl || null, linkText || null, priority || 'normal']
            );

            const messageId = result.rows[0].id;

            if (type === 'user' && targetUserIds && targetUserIds.length > 0) {
                const values = targetUserIds.map((userId: string) => `(${messageId}, '${userId}')`).join(',');
                await client.query(`INSERT INTO banner_message_targets (message_id, user_id) VALUES ${values}`);
            }

            await client.query('COMMIT');

            // Send Push Notification
            // Don't await this so we don't block the response
            const pushTitle = priority === 'high' ? 'Important Message' : 'New Message';
            // Strip markdown for push body (simple regex or just send content)
            // For simplicity, we'll just send the content. Ideally we'd strip markdown.
            const pushBody = content.replace(/[*_~`]/g, '');

            sendBatchPushNotification(
                type === 'user' ? targetUserIds : null,
                {
                    title: pushTitle,
                    body: pushBody,
                    url: linkUrl || '/'
                }
            );

            res.status(201).json({ message: 'Banner message created', id: messageId });
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('Error creating banner message:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});


// --- FEATURE FLAGS ---

// Get all feature flags
router.get('/feature-flags', async (req: Request, res: Response) => {
    try {
        const { getAllFeatureFlags } = await import('../utils/featureFlags.js');
        const flags = await getAllFeatureFlags();
        res.json(flags);
    } catch (error) {
        console.error('Error fetching feature flags:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update a feature flag
router.put('/feature-flags/:key', async (req: Request, res: Response) => {
    try {
        const key = Array.isArray(req.params.key) ? req.params.key[0] : req.params.key;
        const { enabled } = req.body;
        const { updateFeatureFlag } = await import('../utils/featureFlags.js');

        if (!key) {
            return res.status(400).json({ error: 'Feature flag key is required' });
        }

        if (typeof enabled !== 'boolean') {
            return res.status(400).json({ error: 'Enabled status must be a boolean' });
        }

        const updatedFlag = await updateFeatureFlag(key, enabled);

        if (!updatedFlag) {
            return res.status(404).json({ error: 'Feature flag not found' });
        }

        res.json(updatedFlag);
    } catch (error) {
        console.error('Error updating feature flag:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- MINIMUM APP VERSIONS (force update) ---

// Get the per-platform minimum app versions
router.get('/app-version-settings', async (req: Request, res: Response) => {
    try {
        const { getMinimumVersions, toFlatMinimumVersions } = await import('../utils/appSettings.js');
        res.json(toFlatMinimumVersions(await getMinimumVersions()));
    } catch (error) {
        console.error('Error fetching minimum app versions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Update any of min_ios_version, min_ios_build, min_android_version, min_android_build (null or '' clears)
router.put('/app-version-settings', async (req: Request, res: Response) => {
    try {
        const { validateMinimumVersionsInput, updateMinimumVersions, toFlatMinimumVersions } = await import('../utils/appSettings.js');
        const validation = validateMinimumVersionsInput(req.body);
        if (validation.ok === false) {
            return res.status(400).json({ error: validation.error });
        }
        const updated = await updateMinimumVersions(validation.updates);
        res.json(toFlatMinimumVersions(updated));
    } catch (error) {
        console.error('Error updating minimum app versions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- NOTIFICATIONS ---

// Send a custom push notification to users in selected groups (or all users)
router.post('/notifications/send', async (req: Request, res: Response) => {
    try {
        const { title, body, url, groupIds } = req.body;
        let audience: string | undefined = req.body.audience;

        if (!title || !body) {
            return res.status(400).json({ error: 'Title and body are required' });
        }

        const hasGroups = Array.isArray(groupIds) && groupIds.length > 0;
        // Backward compatible: older admin clients only send groupIds.
        if (!audience) audience = hasGroups ? 'groups' : 'all';
        if (!['all', 'users', 'guests', 'groups'].includes(audience)) {
            return res.status(400).json({ error: 'audience must be one of: all, users, guests, groups' });
        }

        let userIds: string[] | null = null;

        if (audience === 'groups') {
            if (!hasGroups) {
                return res.status(400).json({ error: 'groupIds is required when audience is groups' });
            }
            // Resolve user IDs from the selected groups
            const result = await pool.query(
                `SELECT DISTINCT user_id FROM user_groups WHERE group_id = ANY($1::text[])`,
                [groupIds]
            );
            userIds = result.rows.map((r: any) => r.user_id);

            if (userIds!.length === 0) {
                return res.status(200).json({ message: 'No users found in selected groups', sent: 0, audience, recipients: 0, devices: 0, targeted: 0, delivered: 0, failed: 0 });
            }
        }

        const delivery = await sendPushToAudienceWithResult(audience as PushAudience, { title, body, url: url || '/' }, userIds);
        const failed = delivery.retryableFailures + delivery.permanentFailures;

        res.json({
            message: delivery.delivered > 0 ? 'Notification sent' : 'Notification was not delivered',
            audience,
            recipients: audience === 'groups' ? userIds!.length : audience,
            devices: delivery.targeted,
            targeted: delivery.targeted,
            delivered: delivery.delivered,
            failed,
        });
    } catch (error) {
        console.error('Error sending admin notification:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- SCHEDULER ---

// Manually trigger the daily reminder job (for testing / catch-up runs)
router.post('/scheduler/run-reminders', async (req: Request, res: Response) => {
    try {
        console.log('Manual reminder trigger invoked by admin.');
        const result = await runDailyReminderJob();
        res.json({ message: 'Reminder job completed', result });
    } catch (error) {
        console.error('Error running manual reminder job:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Manually trigger the daily Bible in a Year reading reminder (all subscribed devices, including guests)
router.post('/scheduler/run-reflection-reminders', async (req: Request, res: Response) => {
    try {
        console.log('Manual Bible in a Year reading reminder trigger invoked by admin.');
        const result = await runDailyReflectionReminderJob();
        res.json({ message: 'Bible in a Year reading reminder job completed', result });
    } catch (error) {
        console.error('Error running manual Bible in a Year reading reminder job:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});


// --- STAGING DAILY MESSAGES (AI Suggestions) ---

// Get staging messages (filterable by date and/or group)
router.get('/staging-messages', async (req: Request, res: Response) => {
    try {
        const { date, groupId, status } = req.query;

        let query = `
            SELECT s.*, g.name as group_name
            FROM staging_daily_messages s
            LEFT JOIN groups g ON s.group_id = g.id
        `;
        const params: any[] = [];
        const conditions: string[] = [];

        if (date) {
            conditions.push(`s.date = $${params.length + 1}`);
            params.push(date);
        }
        if (groupId && groupId !== 'all') {
            conditions.push(`s.group_id = $${params.length + 1}`);
            params.push(groupId);
        }
        if (status) {
            conditions.push(`s.status = $${params.length + 1}`);
            params.push(status);
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        query += ' ORDER BY s.generated_at DESC LIMIT 100';

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching staging messages:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Manually trigger AI generation for a specific date (async — returns immediately)
router.post('/staging-messages/generate', async (req: Request, res: Response) => {
    try {
        const { date } = req.body;

        // Respond immediately — generation can take several minutes
        res.json({
            message: 'AI message generation started. You will receive a push notification when ready.',
            date: date || 'tomorrow'
        });

        // Run asynchronously in the background
        setImmediate(async () => {
            try {
                await runDailyMessageGeneration(date);
            } catch (err) {
                console.error('[Admin] Manual generation failed:', err);
            }
        });
    } catch (error) {
        console.error('Error triggering staging message generation:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Promote a staging message to live daily_messages
router.post('/staging-messages/:id/promote', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        // Fetch the staging message
        const stagingResult = await pool.query(
            'SELECT * FROM staging_daily_messages WHERE id = $1',
            [id]
        );

        if (stagingResult.rows.length === 0) {
            return res.status(404).json({ error: 'Staging message not found' });
        }

        const staging = stagingResult.rows[0];
        const targetDate = req.body.targetDate || staging.date;

        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const contentStr = typeof staging.content === 'string' ? staging.content : JSON.stringify(staging.content);

            // Upsert into daily_messages (using targetDate + group_id)
            const liveId = `msg-${targetDate}-${staging.group_id}`;
            await client.query(
                `INSERT INTO daily_messages (id, date, content, group_id)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (date, group_id)
                 DO UPDATE SET content = EXCLUDED.content`,
                [liveId, targetDate, contentStr, staging.group_id]
            );

            // Mark staging message as promoted
            await client.query(
                `UPDATE staging_daily_messages SET status = 'promoted' WHERE id = $1`,
                [id]
            );

            // Shift any pending staged messages for the target date to the next available date
            await shiftStagedMessages(client, targetDate, staging.group_id);

            await client.query('COMMIT');

            res.json({
                message: 'Message promoted to live successfully',
                liveId,
                date: targetDate,
                originalDate: staging.date,
                groupId: staging.group_id
            });
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('Error promoting staging message:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a staging message
router.delete('/staging-messages/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const result = await pool.query(
            'DELETE FROM staging_daily_messages WHERE id = $1 RETURNING *',
            [id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Staging message not found' });
        }

        res.json({ message: 'Staging message deleted' });
    } catch (error) {
        console.error('Error deleting staging message:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// --- STAGING GAMES (AI Suggestions) ---

// Get staging games
router.get('/staging-games', async (req: Request, res: Response) => {
    try {
        const { type, status } = req.query;
        let query = 'SELECT * FROM staging_games';
        const params: any[] = [];
        const conditions: string[] = [];

        if (type && type !== 'all') {
            conditions.push(`type = $${params.length + 1}`);
            params.push(type);
        }
        if (status && status !== 'all') {
            conditions.push(`status = $${params.length + 1}`);
            params.push(status);
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }
        query += ' ORDER BY generated_at DESC';

        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (error) {
        console.error('Error fetching staging games:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Manually generate staging games
router.post('/staging-games/generate', async (req: Request, res: Response) => {
    try {
        const { types } = req.body;
        if (!types || !Array.isArray(types)) {
            return res.status(400).json({ error: 'types array is required' });
        }

        // Respond immediately
        res.json({ 
            message: 'AI game generation started in the background. Refresh the page in a few minutes.', 
            generatedCount: types.length 
        });
        
        // Run asynchronously in the background
        setImmediate(async () => {
            const model = process.env.OLLAMA_MODEL || 'gemma4:e4b';
            try {
                for (const type of types) {
                    const examplesResult = await pool.query(
                        "SELECT data FROM games WHERE type = $1 ORDER BY created_at DESC LIMIT 2",
                        [type]
                    );
                    const examples = examplesResult.rows.map((r: any) => r.data);
                    const gameData = await generateGameSuggestion(type, examples);
                    const id = `staging-game-${type}-${Date.now()}`;
                    
                    await pool.query(
                        `INSERT INTO staging_games (id, type, data, status, model)
                         VALUES ($1, $2, $3, 'pending', $4)`,
                        [id, type, JSON.stringify(gameData), model]
                    );
                }
            } catch (err) {
                console.error('[Admin] Manual game generation failed:', err);
            }
        });
    } catch (error) {
        console.error('Error triggering staging games generation:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Promote a staging game
router.post('/staging-games/:id/promote', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { challengeId, date } = req.body;

        if (!challengeId || !date) {
            return res.status(400).json({ error: 'Challenge ID and date are required' });
        }

        const stagingResult = await pool.query(
            'SELECT * FROM staging_games WHERE id = $1',
            [id]
        );

        if (stagingResult.rows.length === 0) {
            return res.status(404).json({ error: 'Staging game not found' });
        }

        const staging = stagingResult.rows[0];
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const liveId = `game-${challengeId}-${date}-${staging.type}-${Date.now()}`;
            const dataStr = typeof staging.data === 'string' ? staging.data : JSON.stringify(staging.data);

            await client.query(
                `INSERT INTO games (id, challenge_id, date, type, data)
                 VALUES ($1, $2, $3, $4, $5)`,
                [liveId, challengeId, date, staging.type, dataStr]
            );

            await client.query(
                `UPDATE staging_games SET status = 'promoted' WHERE id = $1`,
                [id]
            );

            await client.query('COMMIT');

            res.json({ message: 'Game promoted to live successfully', liveId });
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }
    } catch (error) {
        console.error('Error promoting staging game:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a staging game
router.delete('/staging-games/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const result = await pool.query(
            'DELETE FROM staging_games WHERE id = $1 RETURNING *',
            [id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Staging game not found' });
        }

        res.json({ message: 'Staging game deleted' });
    } catch (error) {
        console.error('Error deleting staging game:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

export default router;