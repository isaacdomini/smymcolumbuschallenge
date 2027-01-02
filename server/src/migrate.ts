import pool from './db/pool.js';

const migrations = [
  // Users table - Initial creation
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(255) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    password VARCHAR(255),
    is_verified BOOLEAN DEFAULT false,
    verification_token VARCHAR(255),
    email_notifications BOOLEAN DEFAULT true
  )`,

  // ADDED: Columns for password reset
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_password_token VARCHAR(255)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_password_expires BIGINT`,

  // ADDED: Admin flag
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT false`,

  // Challenges table
  `CREATE TABLE IF NOT EXISTS challenges (
    id VARCHAR(255) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    start_date TIMESTAMP NOT NULL,
    end_date TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Games table
  `CREATE TABLE IF NOT EXISTS games (
    id VARCHAR(255) PRIMARY KEY,
    challenge_id VARCHAR(255) NOT NULL REFERENCES challenges(id),
    date TIMESTAMP NOT NULL,
    type VARCHAR(50) NOT NULL,
    data JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Game submissions table
  `CREATE TABLE IF NOT EXISTS game_submissions (
    id VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id),
    game_id VARCHAR(255) NOT NULL REFERENCES games(id),
    challenge_id VARCHAR(255) NOT NULL REFERENCES challenges(id),
    completed_at TIMESTAMP NOT NULL,
    started_at TIMESTAMP,
    time_taken INTEGER NOT NULL,
    mistakes INTEGER NOT NULL,
    score INTEGER NOT NULL,
    submission_data JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Game progress table
  `CREATE TABLE IF NOT EXISTS game_progress (
    id VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id),
    game_id VARCHAR(255) NOT NULL REFERENCES games(id),
    game_state JSONB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, game_id)
  )`,

  // push_subscriptions table
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    keys JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // visit_logs table
  `CREATE TABLE IF NOT EXISTS visit_logs (
    id SERIAL PRIMARY KEY,
    ip_address INET,
    user_agent TEXT,
    path TEXT NOT NULL,
    method VARCHAR(10) NOT NULL,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
    metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT UNIQUE,
    keys JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // MODIFIED: Add columns for native push tokens
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS device_token TEXT`,
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS platform VARCHAR(10)`,
  `ALTER TABLE push_subscriptions ALTER COLUMN endpoint DROP NOT NULL`,
  `ALTER TABLE push_subscriptions ALTER COLUMN keys DROP NOT NULL`,
  `ALTER TABLE push_subscriptions DROP CONSTRAINT IF EXISTS unique_device_token`,
  `ALTER TABLE push_subscriptions ADD CONSTRAINT unique_device_token UNIQUE (device_token)`,

  // Guest push subscriptions: allow rows without a user, keyed by a per-install device id
  `ALTER TABLE push_subscriptions ALTER COLUMN user_id DROP NOT NULL`,
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS device_id VARCHAR(64)`,
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
  `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_device_id ON push_subscriptions (device_id)`,
  // Devices that schedule their own local reading reminders (refreshed whenever the app syncs)
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS handles_local_reminders BOOLEAN NOT NULL DEFAULT false`,

  // Bible in a Year reading progress per user
  `CREATE TABLE IF NOT EXISTS bible_reading_completions (
    user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 365),
    completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, day_number)
  )`,

  // Per-user Bible in a Year reminder preferences (missing row = defaults: enabled, 5 AM and 7 PM ET)
  `CREATE TABLE IF NOT EXISTS user_reading_preferences (
    user_id VARCHAR(255) PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    reading_reminders_enabled BOOLEAN NOT NULL DEFAULT true,
    morning_reminder_hour INTEGER DEFAULT 5 CHECK (morning_reminder_hour BETWEEN 0 AND 23),
    evening_reminder_hour INTEGER DEFAULT 19 CHECK (evening_reminder_hour BETWEEN 0 AND 23),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  `ALTER TABLE user_reading_preferences ALTER COLUMN morning_reminder_hour SET DEFAULT 5`,

  // Dedupe log so the hourly reminder job never sends the same slot twice in a day
  `CREATE TABLE IF NOT EXISTS reading_reminder_dispatches (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
    reading_date DATE NOT NULL,
    slot VARCHAR(20) NOT NULL,
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  // Guest reminders are claimed per guest subscription so one guest's success doesn't block retrying another.
  // Existing guest rows keep recipient_key NULL and still mean "all guests for that day".
  `ALTER TABLE reading_reminder_dispatches ADD COLUMN IF NOT EXISTS recipient_key TEXT`,
  `DROP INDEX IF EXISTS idx_reading_reminder_dispatches_unique`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_reading_reminder_dispatches_recipient_unique ON reading_reminder_dispatches ((COALESCE(user_id, '__guest__')), (COALESCE(recipient_key, '')), reading_date, slot)`,


  // Indexes
  `CREATE INDEX IF NOT EXISTS idx_games_challenge_id ON games(challenge_id)`,
  `CREATE INDEX IF NOT EXISTS idx_games_date ON games(date)`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_user_id ON game_submissions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_game_id ON game_submissions(game_id)`,
  `CREATE INDEX IF NOT EXISTS idx_submissions_challenge_id ON game_submissions(challenge_id)`,
  `CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON push_subscriptions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_visit_logs_created_at ON visit_logs(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_visit_logs_ip_address ON visit_logs(ip_address)`,
  `CREATE INDEX IF NOT EXISTS idx_visit_logs_path ON visit_logs(path)`,

  // Daily Messages table
  `CREATE TABLE IF NOT EXISTS daily_messages (
    id VARCHAR(255) PRIMARY KEY,
    date VARCHAR(10) NOT NULL UNIQUE,
    content JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Convert daily_messages content to JSONB
  `ALTER TABLE daily_messages ALTER COLUMN content TYPE JSONB USING content::jsonb`,

  // Remove title column
  `ALTER TABLE daily_messages DROP COLUMN IF EXISTS title`,

  // notification_logs table
  `CREATE TABLE IF NOT EXISTS notification_logs (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
    type VARCHAR(50) NOT NULL,
    recipient TEXT NOT NULL,
    content JSONB NOT NULL,
    status VARCHAR(20) NOT NULL,
    error TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notification_logs_user_id ON notification_logs(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notification_logs_type ON notification_logs(type)`,
  `CREATE INDEX IF NOT EXISTS idx_notification_logs_created_at ON notification_logs(created_at)`,

  // Support Tickets table
  `CREATE TABLE IF NOT EXISTS support_tickets (
    id VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
    email VARCHAR(255) NOT NULL,
    issue TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_email ON support_tickets(email)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status)`,
  `CREATE INDEX IF NOT EXISTS idx_support_tickets_created_at ON support_tickets(created_at)`,

  // Ticket Notes table
  `CREATE TABLE IF NOT EXISTS ticket_notes (
    id VARCHAR(255) PRIMARY KEY,
    ticket_id VARCHAR(255) NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
    note TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ticket_notes_ticket_id ON ticket_notes(ticket_id)`,

  // Banner Messages table
  `CREATE TABLE IF NOT EXISTS banner_messages (
    id SERIAL PRIMARY KEY,
    content TEXT NOT NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('system', 'user')),
    link_url TEXT,
    link_text TEXT,
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP
  );
CREATE TABLE IF NOT EXISTS banner_message_targets (
    message_id INTEGER REFERENCES banner_messages(id) ON DELETE CASCADE,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, user_id)
  );
CREATE TABLE IF NOT EXISTS user_message_dismissals (
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
    message_id INTEGER REFERENCES banner_messages(id) ON DELETE CASCADE,
    dismissed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, message_id)
  )`,
  `ALTER TABLE banner_messages ADD COLUMN IF NOT EXISTS link_url TEXT`,
  `ALTER TABLE banner_messages ADD COLUMN IF NOT EXISTS link_text TEXT`,
  `ALTER TABLE banner_messages ADD COLUMN IF NOT EXISTS priority VARCHAR(20) DEFAULT 'normal'`,

  // ADDED: Word Bank for Challenges
  `ALTER TABLE challenges ADD COLUMN IF NOT EXISTS word_bank JSONB`,

  // feature_flags table
  `CREATE TABLE IF NOT EXISTS feature_flags (
    key VARCHAR(255) PRIMARY KEY,
    enabled BOOLEAN DEFAULT false,
    description TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Seed default flag for game revisit
  `INSERT INTO feature_flags (key, enabled, description) 
   VALUES ('allow_game_revisit', true, 'Allow users to revisit completed games')
   ON CONFLICT (key) DO NOTHING`,

  // Groups table
  `CREATE TABLE IF NOT EXISTS groups (
    id VARCHAR(255) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,

  // Initialize default group if it doesn't exist
  `INSERT INTO groups (id, name) VALUES ('default', 'General') ON CONFLICT (id) DO NOTHING`,

  // User Groups table (Many-to-Many)
  `CREATE TABLE IF NOT EXISTS user_groups (
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
    group_id VARCHAR(255) REFERENCES groups(id) ON DELETE CASCADE,
    role VARCHAR(50) DEFAULT 'member',
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, group_id)
  )`,

  // Add group_id to challenges
  `ALTER TABLE challenges ADD COLUMN IF NOT EXISTS group_id VARCHAR(255) REFERENCES groups(id) DEFAULT 'default'`,

  // Add group_id to daily_messages
  `ALTER TABLE daily_messages ADD COLUMN IF NOT EXISTS group_id VARCHAR(255) REFERENCES groups(id) DEFAULT 'default'`,

  // Drop old unique constraint on daily_messages date if it exists (using a DO block to handle conditional drop)
  `DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'daily_messages_date_key') THEN
      ALTER TABLE daily_messages DROP CONSTRAINT daily_messages_date_key;
    END IF;
  END $$`,

  // Add new unique constraint for date + group
  `ALTER TABLE daily_messages DROP CONSTRAINT IF EXISTS daily_messages_date_group_key`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_messages_date_group ON daily_messages(date, group_id)`,

  // Migrate existing users to default group
  `INSERT INTO user_groups (user_id, group_id, role)
   SELECT id, 'default', CASE WHEN is_admin THEN 'admin' ELSE 'member' END
   FROM users
   ON CONFLICT (user_id, group_id) DO NOTHING`,

  // Passkey credentials table
  `CREATE TABLE IF NOT EXISTS passkey_credentials (
    id TEXT PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    counter BIGINT NOT NULL DEFAULT 0,
    transports JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_passkey_credentials_user_id ON passkey_credentials(user_id)`,

  // Passkey challenges table (temporary, TTL enforced by expires_at)
  `CREATE TABLE IF NOT EXISTS passkey_challenges (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) REFERENCES users(id) ON DELETE CASCADE,
    challenge TEXT NOT NULL UNIQUE,
    type VARCHAR(20) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_passkey_challenges_challenge ON passkey_challenges(challenge)`,
  `CREATE INDEX IF NOT EXISTS idx_passkey_challenges_expires_at ON passkey_challenges(expires_at)`,

  // Add public/private visibility to groups
  `ALTER TABLE groups ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT false`,

  // Group Invites table
  `CREATE TABLE IF NOT EXISTS group_invites (
    id VARCHAR(255) PRIMARY KEY,
    group_id VARCHAR(255) NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    code VARCHAR(20) NOT NULL UNIQUE,
    created_by VARCHAR(255) REFERENCES users(id) ON DELETE SET NULL,
    max_uses INTEGER DEFAULT NULL,
    uses INTEGER DEFAULT 0,
    expires_at TIMESTAMP DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_group_invites_group_id ON group_invites(group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_group_invites_code ON group_invites(code)`,

  // Staging Daily Messages table (AI-generated suggestions pending admin review)
  `CREATE TABLE IF NOT EXISTS staging_daily_messages (
    id VARCHAR(255) PRIMARY KEY,
    date VARCHAR(10) NOT NULL,
    group_id VARCHAR(255) REFERENCES groups(id) DEFAULT 'default',
    content JSONB NOT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    model VARCHAR(100),
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_staging_daily_messages_date ON staging_daily_messages(date)`,
  `CREATE INDEX IF NOT EXISTS idx_staging_daily_messages_group ON staging_daily_messages(group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_staging_daily_messages_status ON staging_daily_messages(status)`,

  // Staging Games table (AI-generated game suggestions pending admin review)
  `CREATE TABLE IF NOT EXISTS staging_games (
    id VARCHAR(255) PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    data JSONB NOT NULL,
    status VARCHAR(20) DEFAULT 'pending',
    model VARCHAR(100),
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_staging_games_type ON staging_games(type)`,
  `CREATE INDEX IF NOT EXISTS idx_staging_games_status ON staging_games(status)`,

  // App settings (key/value). Used for the per-platform minimum app versions.
  // Values stay NULL until an admin sets them, so no app is forced to update by default.
  `CREATE TABLE IF NOT EXISTS app_settings (
    key VARCHAR(255) PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `INSERT INTO app_settings (key, value)
   VALUES ('min_ios_version', NULL), ('min_ios_build', NULL), ('min_android_version', NULL), ('min_android_build', NULL)
   ON CONFLICT (key) DO NOTHING`,

  // When a device's local reading reminder schedule runs out (replaces the 28-days-since-sync check)
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS local_reminders_until TIMESTAMPTZ`,

  // Exact UTC instant for new Bible in a Year completions (existing rows stay NULL and fall back to completed_at)
  `ALTER TABLE bible_reading_completions ADD COLUMN IF NOT EXISTS completed_at_tz TIMESTAMPTZ`,

  // User's last reported IANA device time zone for local reading reminders and streaks
  `ALTER TABLE user_reading_preferences ADD COLUMN IF NOT EXISTS time_zone TEXT`,

  // Track Bible in a Year completions per yearly cycle so prior-year rows don't block new cycles
  `ALTER TABLE bible_reading_completions ADD COLUMN IF NOT EXISTS cycle_year INTEGER`,

  // Backfill cycle_year from completed_at_tz (falling back to completed_at in DB session TZ)
  // converted into user_reading_preferences.time_zone (falling back to America/New_York).
  // Dates before the 2027-01-01 plan start are assigned to the 2027 cycle.
  `WITH resolved_tz AS (
    SELECT p.user_id, tz.name AS time_zone
    FROM user_reading_preferences p
    JOIN pg_timezone_names tz ON tz.name = btrim(p.time_zone)
  )
  UPDATE bible_reading_completions c
  SET cycle_year = GREATEST(
    2027,
    COALESCE(
      EXTRACT(YEAR FROM (
        COALESCE(c.completed_at_tz, c.completed_at AT TIME ZONE current_setting('TimeZone'))
        AT TIME ZONE COALESCE(target.time_zone, 'America/New_York')
      ))::INTEGER,
      2027
    )
  )
  FROM (
    SELECT c2.ctid, r.time_zone
    FROM bible_reading_completions c2
    LEFT JOIN resolved_tz r ON r.user_id = c2.user_id
    WHERE c2.cycle_year IS NULL
  ) target
  WHERE c.ctid = target.ctid
    AND c.cycle_year IS NULL`,

  // Enforce NOT NULL on cycle_year (guarded so reruns are no-ops)
  `DO $$ BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'bible_reading_completions'
        AND column_name = 'cycle_year'
        AND is_nullable = 'YES'
    ) THEN
      ALTER TABLE bible_reading_completions ALTER COLUMN cycle_year SET NOT NULL;
    END IF;
  END $$`,

  // Enforce minimum valid cycle year (guarded so reruns are no-ops)
  `DO $$ BEGIN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = current_schema()
        AND t.relname = 'bible_reading_completions'
        AND c.conname = 'bible_reading_completions_cycle_year_check'
    ) THEN
      ALTER TABLE bible_reading_completions
        ADD CONSTRAINT bible_reading_completions_cycle_year_check
        CHECK (cycle_year >= 2027);
    END IF;
  END $$`,

  // Make (user_id, day_number, cycle_year) the primary key (replacing the old
  // (user_id, day_number) PK on prod and dropping the redundant unique constraint on beta)
  `DO $$
  DECLARE
    old_pk_name text;
    redundant_uq record;
  BEGIN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = current_schema()
        AND t.relname = 'bible_reading_completions'
        AND c.contype = 'p'
        AND (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        ) = ARRAY['user_id', 'day_number', 'cycle_year']
    ) THEN
      SELECT c.conname INTO old_pk_name
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = current_schema()
        AND t.relname = 'bible_reading_completions'
        AND c.contype = 'p'
        AND (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        ) = ARRAY['user_id', 'day_number']
      LIMIT 1;

      IF old_pk_name IS NOT NULL THEN
        EXECUTE format(
          'ALTER TABLE %I.%I DROP CONSTRAINT %I',
          current_schema(),
          'bible_reading_completions',
          old_pk_name
        );
      END IF;

      EXECUTE format(
        'ALTER TABLE %I.%I ADD CONSTRAINT %I PRIMARY KEY (user_id, day_number, cycle_year)',
        current_schema(),
        'bible_reading_completions',
        'bible_reading_completions_pkey'
      );
    END IF;

    -- Now that the PK covers (user_id, day_number, cycle_year), drop any redundant UNIQUE constraint on it
    FOR redundant_uq IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = current_schema()
        AND t.relname = 'bible_reading_completions'
        AND c.contype = 'u'
        AND (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
        ) = ARRAY['user_id', 'day_number', 'cycle_year']
    LOOP
      EXECUTE format(
        'ALTER TABLE %I.%I DROP CONSTRAINT %I',
        current_schema(),
        'bible_reading_completions',
        redundant_uq.conname
      );
    END LOOP;
  END $$`,

  // Saved / bookmarked verses for logged-in users (guests keep theirs in localStorage)
  `CREATE TABLE IF NOT EXISTS saved_verses (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(255) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 365),
    lang VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ml', 'hi', 'es')),
    book_id VARCHAR(64) NOT NULL,
    book_name VARCHAR(120) NOT NULL,
    chapter INTEGER NOT NULL CHECK (chapter >= 1),
    verse_start INTEGER NOT NULL CHECK (verse_start >= 1),
    verse_end INTEGER NOT NULL CHECK (verse_end >= verse_start),
    reference VARCHAR(200) NOT NULL,
    text TEXT NOT NULL,
    highlight_color VARCHAR(20) NOT NULL DEFAULT 'amber',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, day_number, lang, book_id, chapter, verse_start, verse_end)
  )`,
  `DO $$
  DECLARE
    tbl TEXT;
    con RECORD;
    has_es_check BOOLEAN;
  BEGIN
    FOREACH tbl IN ARRAY ARRAY['saved_verses', 'biy_media_episodes'] LOOP
      SELECT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = current_schema()
          AND t.relname = tbl
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%lang%'
          AND pg_get_constraintdef(c.oid) LIKE '%''hi''%'
          AND pg_get_constraintdef(c.oid) LIKE '%''es''%'
      ) INTO has_es_check;

      IF NOT has_es_check THEN
        FOR con IN
          SELECT c.conname
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = current_schema()
            AND t.relname = tbl
            AND c.contype = 'c'
            AND pg_get_constraintdef(c.oid) ILIKE '%lang%'
        LOOP
          EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', current_schema(), tbl, con.conname);
        END LOOP;
        EXECUTE format(
          'ALTER TABLE %I.%I ADD CONSTRAINT %I CHECK (lang IN (''en'', ''ml'', ''hi'', ''es''))',
          current_schema(),
          tbl,
          tbl || '_lang_check'
        );
      END IF;
    END LOOP;
  END $$`,
  `CREATE INDEX IF NOT EXISTS idx_saved_verses_user_created ON saved_verses (user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_saved_verses_user_day ON saved_verses (user_id, day_number)`,

  // Dynamically synced Bible in a Year media episodes (e.g. Hindi daily Fireside + YouTube feeds).
  // Kept in Postgres so YouTube's rolling 15-item Atom feed never drops older days across restarts.
  `CREATE TABLE IF NOT EXISTS biy_media_episodes (
    lang VARCHAR(5) NOT NULL CHECK (lang IN ('en', 'ml', 'hi', 'es')),
    day_number INTEGER NOT NULL CHECK (day_number BETWEEN 1 AND 365),
    audio_url TEXT,
    episode_url TEXT,
    youtube_id VARCHAR(16),
    youtube_url TEXT,
    title TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (lang, day_number)
  )`
];

async function runMigrations() {
  const client = await pool.connect();
  try {
    console.log('Running migrations...');
    for (const migration of migrations) {
      await client.query(migration);
    }

    // Seed default challenge
    await client.query(
      'INSERT INTO challenges (id, name, start_date, end_date) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date',
      ['challenge-default', 'General Collection', new Date('2027-01-01T00:00:00Z'), new Date('2030-12-31T23:59:59Z')]
    );

    console.log('Migrations completed successfully!');
  } catch (error) {
    console.error('Migration error:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] && process.argv[1].includes('migrate.js')) {
  runMigrations().then(() => pool.end());
} else {
  runMigrations().then(() => pool.end());
}