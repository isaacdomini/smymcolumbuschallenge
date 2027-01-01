import crypto from 'crypto';
import fs from 'fs';

export interface SupportTicketIssueInput {
  ticketId: string;
  email: string;
  userId?: string | null;
  issue: string;
  createdAt?: Date;
}

export interface CreatedGitHubIssue {
  number: number;
  url: string;
}

export interface GitHubIssuesConfig {
  repo: string;
  token?: string;
  appId?: string;
  installationId?: string;
  privateKey?: string;
  assignees: string[];
  labels: string[];
  includeDetails: boolean;
  appUrl?: string;
  apiBaseUrl: string;
}

interface CachedInstallationToken {
  cacheKey: string;
  token: string;
  expiresAtMs: number;
}

const DEFAULT_API_BASE_URL = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_EXPIRY_BUFFER_MS = 2 * 60 * 1000;

let cachedToken: CachedInstallationToken | null = null;

function parseCsvList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map(item => item.trim().replace(/^@/, ''))
    .filter(Boolean);
}

function normalizePrivateKey(raw: string | undefined, keyPath: string | undefined): string | undefined {
  const fromEnv = raw?.trim();
  if (fromEnv) {
    // Support literal "\n" escapes inside single-line .env values and base64-encoded PEMs.
    if (fromEnv.includes('-----BEGIN')) {
      return fromEnv.replace(/\\n/g, '\n');
    }
    try {
      const decoded = Buffer.from(fromEnv, 'base64').toString('utf8');
      if (decoded.includes('-----BEGIN')) {
        return decoded;
      }
    } catch {
      // Fall through to returning undefined if unreadable.
    }
    return undefined;
  }

  const trimmedPath = keyPath?.trim();
  if (!trimmedPath) return undefined;
  try {
    return fs.readFileSync(trimmedPath, 'utf8');
  } catch (err) {
    console.error('Failed to read GITHUB_APP_PRIVATE_KEY_PATH:', err);
    return undefined;
  }
}

export function isValidRepoSlug(repo: string): boolean {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo);
}

export function loadGitHubIssuesConfig(env: NodeJS.ProcessEnv = process.env): GitHubIssuesConfig | null {
  const repo = env.GITHUB_ISSUES_REPO?.trim();
  if (!repo || !isValidRepoSlug(repo)) {
    return null;
  }

  const appId = env.GITHUB_APP_ID?.trim();
  const installationId = env.GITHUB_APP_INSTALLATION_ID?.trim();
  const privateKey = normalizePrivateKey(env.GITHUB_APP_PRIVATE_KEY, env.GITHUB_APP_PRIVATE_KEY_PATH);
  const token = env.GITHUB_ISSUES_TOKEN?.trim();

  const hasAppAuth = Boolean(appId && installationId && privateKey);
  if (!hasAppAuth && !token) {
    return null;
  }

  const includeDetailsRaw = env.GITHUB_ISSUES_INCLUDE_DETAILS?.trim().toLowerCase();
  const includeDetails = includeDetailsRaw === 'false' || includeDetailsRaw === '0' ? false : true;

  const labelsRaw = env.GITHUB_ISSUES_LABELS;
  const labels = labelsRaw !== undefined ? parseCsvList(labelsRaw) : ['support'];

  return {
    repo,
    token,
    appId: hasAppAuth ? appId : undefined,
    installationId: hasAppAuth ? installationId : undefined,
    privateKey: hasAppAuth ? privateKey : undefined,
    assignees: parseCsvList(env.GITHUB_ISSUES_ASSIGNEES),
    labels,
    includeDetails,
    appUrl: env.APP_URL?.trim().replace(/\/+$/, ''),
    apiBaseUrl: (env.GITHUB_API_URL?.trim().replace(/\/+$/, '')) || DEFAULT_API_BASE_URL,
  };
}

function base64UrlEncode(value: Buffer | string): string {
  return Buffer.from(value)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function createGitHubAppJwt(appId: string, privateKey: string, nowSec: number = Math.floor(Date.now() / 1000)): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    iat: nowSec - 60,
    exp: nowSec + 9 * 60,
    iss: appId,
  }));
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${signingInput}.${signature}`;
}

export function resetGitHubTokenCacheForTests(): void {
  cachedToken = null;
}

async function resolveAuthToken(config: GitHubIssuesConfig, fetchImpl: typeof fetch): Promise<string> {
  if (config.appId && config.installationId && config.privateKey) {
    const cacheKey = `${config.apiBaseUrl}|${config.appId}|${config.installationId}`;
    if (cachedToken && cachedToken.cacheKey === cacheKey && cachedToken.expiresAtMs - TOKEN_EXPIRY_BUFFER_MS > Date.now()) {
      return cachedToken.token;
    }

    const jwt = createGitHubAppJwt(config.appId, config.privateKey);
    const res = await fetchImpl(`${config.apiBaseUrl}/app/installations/${config.installationId}/access_tokens`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub App token exchange failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = await res.json() as { token?: string; expires_at?: string };
    if (!data.token) {
      throw new Error('GitHub App token exchange returned no token');
    }

    const parsedExpiry = data.expires_at ? Date.parse(data.expires_at) : NaN;
    cachedToken = {
      cacheKey,
      token: data.token,
      expiresAtMs: Number.isFinite(parsedExpiry) ? parsedExpiry : Date.now() + 55 * 60 * 1000,
    };
    return data.token;
  }

  if (config.token) {
    return config.token;
  }

  throw new Error('GitHub issues auth is not configured');
}

function escapeBackticksForFence(text: string): { fence: string; content: string } {
  const matches = text.match(/`+/g);
  const maxRun = matches ? Math.max(...matches.map(m => m.length)) : 0;
  const fence = '`'.repeat(Math.max(3, maxRun + 1));
  return { fence, content: text };
}

function formatInlineCode(text: string): string {
  const singleLine = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  const matches = singleLine.match(/`+/g);
  const maxRun = matches ? Math.max(...matches.map(m => m.length)) : 0;
  const delim = '`'.repeat(Math.max(1, maxRun + 1));
  const needsPadding = singleLine.startsWith('`') || singleLine.endsWith('`') || singleLine.startsWith(' ') || singleLine.endsWith(' ');
  return needsPadding ? `${delim} ${singleLine} ${delim}` : `${delim}${singleLine}${delim}`;
}

export function buildSupportIssuePayload(
  input: SupportTicketIssueInput,
  config: Pick<GitHubIssuesConfig, 'assignees' | 'labels' | 'includeDetails' | 'appUrl'>
): { title: string; body: string; assignees?: string[]; labels?: string[] } {
  const singleLine = input.issue.replace(/\s+/g, ' ').trim();
  const snippet = singleLine.length > 72 ? `${singleLine.slice(0, 69)}...` : singleLine;
  const title = config.includeDetails && snippet
    ? `[Support] ${snippet} (${input.ticketId})`
    : `[Support] New ticket ${input.ticketId}`;

  const lines: string[] = [
    `New support ticket submitted via Selah.`,
    '',
    `- **Ticket ID:** \`${input.ticketId}\``,
  ];

  if (input.createdAt) {
    lines.push(`- **Submitted:** ${input.createdAt.toISOString()}`);
  }

  if (config.includeDetails) {
    lines.push(`- **Email:** ${formatInlineCode(input.email)}`);
    lines.push(`- **User ID:** ${input.userId ? formatInlineCode(input.userId) : 'guest'}`);
  } else {
    lines.push(`- **Details:** omitted (view in the admin dashboard)`);
  }

  if (config.appUrl) {
    lines.push(`- **Admin dashboard:** ${config.appUrl}`);
  }

  if (config.includeDetails) {
    const { fence, content } = escapeBackticksForFence(input.issue);
    lines.push('', '### Message', '', fence, content, fence);
  }

  if (config.assignees.length > 0) {
    lines.push('', `cc ${config.assignees.map(u => `@${u}`).join(' ')}`);
  }

  const payload: { title: string; body: string; assignees?: string[]; labels?: string[] } = {
    title,
    body: lines.join('\n'),
  };
  if (config.assignees.length > 0) payload.assignees = config.assignees;
  if (config.labels.length > 0) payload.labels = config.labels;
  return payload;
}

/**
 * Creates a GitHub issue for a new support ticket when configured.
 * Returns null if disabled or if creating the issue fails (never throws).
 */
export async function createSupportTicketIssue(
  input: SupportTicketIssueInput,
  options?: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch }
): Promise<CreatedGitHubIssue | null> {
  const config = loadGitHubIssuesConfig(options?.env);
  if (!config) {
    return null;
  }

  const fetchImpl = options?.fetchImpl ?? fetch;

  try {
    const authToken = await resolveAuthToken(config, fetchImpl);
    const payload = buildSupportIssuePayload(input, config);
    const res = await fetchImpl(`${config.apiBaseUrl}/repos/${config.repo}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error(`Failed to create GitHub issue for ticket ${input.ticketId} (${res.status}): ${errBody.slice(0, 300)}`);
      return null;
    }

    const created = await res.json() as { number?: number; html_url?: string };
    if (typeof created.number !== 'number' || typeof created.html_url !== 'string') {
      console.error(`GitHub issue response missing number/html_url for ticket ${input.ticketId}`);
      return null;
    }

    console.log(`Created GitHub issue #${created.number} for ticket ${input.ticketId}`);
    return { number: created.number, url: created.html_url };
  } catch (err) {
    console.error(`Error creating GitHub issue for ticket ${input.ticketId}:`, err);
    return null;
  }
}
