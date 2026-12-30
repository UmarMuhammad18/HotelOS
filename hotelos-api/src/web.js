'use strict';
/** Serves the built web app from the same address as the API, when it has been built. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const express = require('express');
const { notFound } = require('./lib/errors');

const COMPRESS = /\.(js|css|svg|json|webmanifest|html|txt|map)$/;

function contentSecurityPolicy(hashes, { https }) {
  return [
    "default-src 'self'", `script-src 'self'${hashes.map((h) => ` '${h}'`).join('')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
    "connect-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

function webApp(config) {
  const indexFile = path.join(config.webDist, 'index.html');
  let page = { mtime: -1, html: null, hashes: [] };
  /** Re-read when a new build lands, so a deploy does not need a restart. */
  function load() {
    let mtime = 0;
    try { mtime = fs.statSync(indexFile).mtimeMs; } catch { /* not built */ }
    if (mtime !== page.mtime) {
      const html = mtime ? fs.readFileSync(indexFile, 'utf8') : null;
      const inline = html ? [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]) : [];
      page = { mtime, html, hashes: inline.map((s) => `sha256-${crypto.createHash('sha256').update(s).digest('base64')}`) };
      zipped.clear();
    }
    return page;
  }

  const zipped = new Map();
  function sendCompressed(req, res, next) {
    if (!COMPRESS.test(req.path) || !/\bgzip\b/.test(req.get('accept-encoding') ?? '') || req.get('range')) return next();
    const file = path.normalize(path.join(config.webDist, decodeURIComponent(req.path)));
    if (!file.startsWith(config.webDist + path.sep) || file.includes('\0')) return next();
    let entry = zipped.get(file);
    if (!entry) {
      try { const body = fs.readFileSync(file); entry = { body: zlib.gzipSync(body), etag: `"${crypto.createHash('sha1').update(body).digest('base64url')}"` }; } catch { return next(); }
      if (zipped.size < 300) zipped.set(file, entry);
    }
    setCache(res, file);
    res.setHeader('Vary', 'Accept-Encoding'); res.setHeader('ETag', entry.etag);
    if (req.fresh) return res.status(304).end();
    res.setHeader('Content-Encoding', 'gzip');
    res.type(path.extname(file) === '.webmanifest' ? 'application/manifest+json' : path.extname(file));
    return res.end(req.method === 'HEAD' ? undefined : entry.body);
  }
  // Vite puts a content hash in every name under /assets, so those can be kept for good.
  const setCache = (res, file) => res.setHeader('Cache-Control', file.startsWith(path.join(config.webDist, 'assets') + path.sep) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
  const files = express.static(config.webDist, { index: false, redirect: false, setHeaders: setCache });

  function sendPage(req, res, next) {
    if (path.extname(req.path) && req.path !== '/index.html') return next(notFound('That file')); // a missing asset must not come back as HTML
    res.setHeader('Cache-Control', 'no-cache');
    return res.type('html').send(page.html);
  }
  const handler = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next(notFound('That page'));
    if (!load().html) return req.path === '/' ? res.json({ name: 'HotelOS API', health: '/api/health' }) : next(notFound('That page'));
    if (req.path === '/' || req.path === '/index.html') return sendPage(req, res, next);
    return sendCompressed(req, res, (err) => (err ? next(err) : files(req, res, (e) => (e ? next(e) : sendPage(req, res, next)))));
  };
  return { handler, scriptHashes: () => load().hashes };
}
module.exports = { webApp, contentSecurityPolicy };
