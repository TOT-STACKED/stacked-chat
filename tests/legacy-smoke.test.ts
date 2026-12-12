import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * server.js is now a tiny front door: it hands addresses to the compiled app, answers /health for the host,
 * and redirects the retired addresses. Boot the real thing and check exactly that.
 */
let proc: ChildProcess;
let base = '';
const PORT = 4100 + Math.floor(Math.random() * 400);

async function boot(cwd: string, extraEnv: Record<string, string>, port: number): Promise<ChildProcess> {
  const p = spawn('node', [join(cwd, 'server.js')], { cwd, env: { ...process.env, PORT: String(port), LOG_LEVEL: 'silent', ...extraEnv }, stdio: 'ignore' });
  const deadline = Date.now() + 20000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return p; } catch { /* not up yet */ }
    if (Date.now() > deadline) { p.kill(); throw new Error('server did not start'); }
    await new Promise((r) => setTimeout(r, 200));
  }
}

beforeAll(async () => { execSync('npx tsc -p tsconfig.build.json', { stdio: 'inherit' }); proc = await boot(process.cwd(), {}, PORT); base = `http://127.0.0.1:${PORT}`; });
afterAll(() => { proc?.kill(); });

describe('the front door', () => {
  it('answers /health for the host and /healthz from the app', async () => {
    expect(await (await fetch(base + '/health')).json()).toEqual({ status: 'ok' });
    expect((await (await fetch(base + '/healthz')).json()).status).toBe('ok');
  });
  it('serves the apps and the API through it', async () => {
    for (const p of ['/start/', '/chat/', '/manage/', '/console/']) expect((await fetch(base + p)).status, p).toBe(200);
    expect((await (await fetch(base + '/api/v1/openapi.json')).json()).openapi).toBe('3.1.0');
  });
  it('sends the retired addresses to their replacements', async () => {
    for (const p of ['/', '/?join=abc']) { // the front page is where an owner starts a trial
      const res = await fetch(base + p, { redirect: 'manual' });
      expect([res.status, res.headers.get('location')], p).toEqual([302, '/start/']);
    }
    for (const p of ['/app', '/app/', '/app#triage']) {
      const res = await fetch(base + p, { redirect: 'manual' });
      expect([res.status, res.headers.get('location')], p).toEqual([302, '/chat/']);
    }
    const ico = await fetch(base + '/favicon.ico', { redirect: 'manual' });
    expect([ico.status, ico.headers.get('location')]).toEqual([302, '/manage/assets/favicon-32.png']);
    for (const p of ['/admin', '/admin/']) {
      const res = await fetch(base + p, { redirect: 'manual' });
      expect([res.status, res.headers.get('location')], p).toEqual([302, '/console/']);
    }
  });
  it('the old admin and widget endpoints no longer exist', async () => {
    for (const [m, p] of [['POST', '/admin-login'], ['GET', '/admin/status'], ['GET', '/analytics'], ['GET', '/venues/all'], ['GET', '/videos'], ['POST', '/videos/add'], ['POST', '/upload'],
      ['DELETE', '/documents?filename=x'], ['POST', '/scrape'], ['GET', '/youtube/search?q=a'], ['POST', '/youtube/import'], ['POST', '/venue/x/branding'], ['POST', '/ticket/1/close'],
      ['POST', '/history'], ['POST', '/save-conversation'], ['POST', '/venues'], ['POST', '/kb-upload'], ['GET', '/cron/digest'], ['GET', '/report'], ['GET', '/debug/env-check']] as const) {
      expect((await fetch(base + p, { method: m, redirect: 'manual' })).status, `${m} ${p}`).toBe(404);
    }
  });
});

describe('the marketing site (Framer) behind stackedchat.io', () => {
  // a stand-in for Framer: a homepage that links to itself, a redirect, a 404 and a page that errors
  let upstream: Server;
  let up = '';
  let p: ChildProcess | undefined;
  let site = '';
  beforeAll(async () => {
    upstream = createServer((req, res) => {
      if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'framer=1' }); res.end(`<html><head><title>My Framer Site</title><meta name="description" content="Made with Framer"><meta property="og:title" content="My Framer Site"><link href="https://framerusercontent.com/sites/icons/default-favicon-light.v1.png" rel="icon" media="(prefers-color-scheme: light)"><meta name="viewport" content="width=1200"><link rel="canonical" href="${up}/"></head><body><a href="${up}/pricing">Pricing</a></body></html>`); return; }
      if (req.url === '/old') { res.writeHead(301, { Location: `${up}/pricing` }); res.end(); return; }
      if (req.url === '/boom') { res.writeHead(502); res.end('bad'); return; }
      res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('missing');
    });
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', () => r()));
    up = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    const port = 5200 + Math.floor(Math.random() * 300);
    p = await boot(process.cwd(), { MARKETING_SITE_URL: up + '/', PUBLIC_URL: 'https://stackedchat.io' }, port);
    site = `http://127.0.0.1:${port}`;
  });
  afterAll(() => { p?.kill(); upstream?.close(); });

  it('shows the Framer homepage, with its links pointing at stackedchat.io', async () => {
    const res = await fetch(site + '/');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull(); // only safe headers are passed on
    const html = await res.text();
    expect(html).toContain('href="https://stackedchat.io/pricing"');
    expect(html).not.toContain(up);
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
  });
  it('gives each marketing page its own title, description, share image and icons', async () => {
    const html = await (await fetch(site + '/')).text();
    expect(html).toContain('<title>Stacked Chat | The AI staff app for UK hospitality teams</title>');
    expect(html).toMatch(/<meta name="description" content="Your team asks, Stacked Chat answers[^"]*">/);
    expect(html).toContain('<meta property="og:image" content="https://stackedchat.io/manage/assets/og-stacked-chat.png">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('href="/manage/assets/favicon.svg"');
    expect(html).toContain('"@type":"SoftwareApplication"');
    expect(html).not.toContain('framerusercontent.com/sites/icons');
    expect(html).toContain('new MutationObserver(f)'); // keeps the title once Framer's script runs
  });
  it('passes redirects and 404s through, rewritten', async () => {
    const r = await fetch(site + '/old', { redirect: 'manual' });
    expect([r.status, r.headers.get('location')]).toEqual([301, 'https://stackedchat.io/pricing']);
    expect((await fetch(site + '/nope')).status).toBe(404);
  });
  it('keeps the app, old invite links and old addresses working', async () => {
    for (const path of ['/start/', '/chat/', '/manage/']) expect((await fetch(site + path)).status, path).toBe(200);
    const join = await fetch(site + '/?join=abc', { redirect: 'manual' });
    expect([join.status, join.headers.get('location')]).toEqual([302, '/start/']);
    const app = await fetch(site + '/app', { redirect: 'manual' });
    expect(app.headers.get('location')).toBe('/chat/');
  });
  it('falls back when Framer fails: the front page goes to sign-up', async () => {
    expect((await fetch(site + '/boom')).status).toBe(404);
    upstream.close(); upstream.closeAllConnections();
    await new Promise((r) => setTimeout(r, 50));
    const res = await fetch(site + '/', { redirect: 'manual' });
    expect([res.status, res.headers.get('location')]).toEqual([302, '/start/']);
  });
});

describe('fail-safe: the host health check never depends on the app loading', () => {
  it('boots and answers /health when dist/ is missing entirely', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sc-nodist-'));
    copyFileSync('server.js', join(dir, 'server.js'));
    copyFileSync('marketing-seo.js', join(dir, 'marketing-seo.js'));
    const port = 4600 + Math.floor(Math.random() * 300);
    const p = await boot(dir, {}, port);
    try {
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(404); // the app is absent
      expect((await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' })).status).toBe(302);
    } finally { p.kill(); }
  });
  it('DISABLE_MODERN_API=1 switches the app off but keeps /health', async () => {
    const port = 4900 + Math.floor(Math.random() * 300);
    const p = await boot(process.cwd(), { DISABLE_MODERN_API: '1' }, port);
    try {
      expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${port}/api/v1/openapi.json`)).status).toBe(404);
    } finally { p.kill(); }
  });
});
