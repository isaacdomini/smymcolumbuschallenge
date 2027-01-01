import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  buildSupportIssuePayload,
  createGitHubAppJwt,
  createSupportTicketIssue,
  loadGitHubIssuesConfig,
  resetGitHubTokenCacheForTests,
} from './githubIssues.js';

describe('githubIssues service', () => {
  beforeEach(() => {
    resetGitHubTokenCacheForTests();
  });

  it('returns null when repo or auth is missing or repo slug is invalid', () => {
    assert.equal(loadGitHubIssuesConfig({}), null);
    assert.equal(loadGitHubIssuesConfig({ GITHUB_ISSUES_REPO: 'isaacdomini/selah-support' }), null);
    assert.equal(loadGitHubIssuesConfig({ GITHUB_ISSUES_REPO: 'bad-slug', GITHUB_ISSUES_TOKEN: 'tok' }), null);
    assert.equal(loadGitHubIssuesConfig({ GITHUB_ISSUES_TOKEN: 'tok' }), null);
  });

  it('redacts email and message body when GITHUB_ISSUES_INCLUDE_DETAILS=false', () => {
    const payload = buildSupportIssuePayload(
      {
        ticketId: 'ticket-123',
        email: 'user@example.com',
        userId: 'user-42',
        issue: 'Secret problem details',
        createdAt: new Date('2027-01-01T12:00:00Z'),
      },
      {
        assignees: ['isaacdomini'],
        labels: ['support'],
        includeDetails: false,
        appUrl: 'https://smymgame.tesarsoft.com',
      }
    );

    assert.equal(payload.title, '[Support] New ticket ticket-123');
    assert.ok(!payload.body.includes('user@example.com'));
    assert.ok(!payload.body.includes('Secret problem details'));
    assert.ok(payload.body.includes('ticket-123'));
    assert.ok(payload.body.includes('cc @isaacdomini'));
    assert.deepEqual(payload.assignees, ['isaacdomini']);
    assert.deepEqual(payload.labels, ['support']);
  });

  it('safely wraps triple backticks inside the ticket message', () => {
    const payload = buildSupportIssuePayload(
      {
        ticketId: 'ticket-456',
        email: 'user@example.com',
        issue: 'Error:\n```\nboom\n```',
      },
      {
        assignees: ['isaacdomini'],
        labels: ['support'],
        includeDetails: true,
      }
    );

    assert.ok(payload.body.includes('````\nError:\n```\nboom\n```\n````'));
  });

  it('prevents Markdown and mention injection via email and userId', () => {
    const payload = buildSupportIssuePayload(
      {
        ticketId: 'ticket-789',
        email: 'user@example.com\n\ncc @someone `injected`',
        userId: 'user-1\n@other',
        issue: 'Normal issue',
      },
      {
        assignees: ['isaacdomini'],
        labels: ['support'],
        includeDetails: true,
      }
    );

    assert.ok(payload.body.includes('- **Email:** `` user@example.com cc @someone `injected` ``'));
    assert.ok(payload.body.includes('- **User ID:** `user-1 @other`'));
    assert.ok(!payload.body.includes('\n\ncc @someone'));
  });

  it('creates an issue with PAT auth and returns number and url', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ number: 7, html_url: 'https://github.com/isaacdomini/selah-support/issues/7' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await createSupportTicketIssue(
      { ticketId: 'ticket-7', email: 'help@example.com', issue: 'Login button broken' },
      {
        env: {
          GITHUB_ISSUES_REPO: 'isaacdomini/selah-support',
          GITHUB_ISSUES_TOKEN: 'ghp_test',
          GITHUB_ISSUES_ASSIGNEES: '@isaacdomini',
          GITHUB_ISSUES_LABELS: 'support, triage',
        },
        fetchImpl: fakeFetch,
      }
    );

    assert.deepEqual(result, { number: 7, url: 'https://github.com/isaacdomini/selah-support/issues/7' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.github.com/repos/isaacdomini/selah-support/issues');
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer ghp_test');
    const body = JSON.parse(String(calls[0].init?.body));
    assert.deepEqual(body.assignees, ['isaacdomini']);
    assert.deepEqual(body.labels, ['support', 'triage']);
    assert.ok(body.body.includes('Login button broken'));
  });

  it('exchanges a signed GitHub App JWT and caches the installation token', async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const jwt = createGitHubAppJwt('12345', privatePem, 1_700_000_000);
    const [headerB64, payloadB64, sigB64] = jwt.split('.');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    assert.equal(verifier.verify(publicPem, sigB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64'), true);

    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/access_tokens')) {
        return new Response(JSON.stringify({
          token: 'ghs_cached',
          expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        }), { status: 201, headers: { 'Content-Type': 'application/json' } });
      }
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers.Authorization, 'Bearer ghs_cached');
      return new Response(JSON.stringify({ number: 12, html_url: 'https://github.com/isaacdomini/selah-support/issues/12' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const env: NodeJS.ProcessEnv = {
      GITHUB_ISSUES_REPO: 'isaacdomini/selah-support',
      GITHUB_APP_ID: '12345',
      GITHUB_APP_INSTALLATION_ID: '67890',
      GITHUB_APP_PRIVATE_KEY: privatePem.replace(/\n/g, '\\n'),
      GITHUB_ISSUES_ASSIGNEES: 'isaacdomini',
    };

    const first = await createSupportTicketIssue({ ticketId: 't1', email: 'a@b.com', issue: 'First' }, { env, fetchImpl: fakeFetch });
    const second = await createSupportTicketIssue({ ticketId: 't2', email: 'a@b.com', issue: 'Second' }, { env, fetchImpl: fakeFetch });

    assert.equal(first?.number, 12);
    assert.equal(second?.number, 12);
    assert.deepEqual(calls, [
      'https://api.github.com/app/installations/67890/access_tokens',
      'https://api.github.com/repos/isaacdomini/selah-support/issues',
      'https://api.github.com/repos/isaacdomini/selah-support/issues',
    ]);
  });

  it('returns null without throwing when GitHub responds with an error', async () => {
    const fakeFetch: typeof fetch = async () => new Response('boom', { status: 502 });
    const result = await createSupportTicketIssue(
      { ticketId: 'ticket-err', email: 'a@b.com', issue: 'Broken' },
      {
        env: { GITHUB_ISSUES_REPO: 'isaacdomini/selah-support', GITHUB_ISSUES_TOKEN: 'ghp_test' },
        fetchImpl: fakeFetch,
      }
    );
    assert.equal(result, null);
  });
});
