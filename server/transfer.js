// A PIN-guarded HTTP door: another device fetches the history (GET) or sends one back (POST) while the game master shares it.
'use strict';

const crypto = require('crypto');
const express = require('express');
const archive = require('./core/archive');   // archive.dump() returns the export object
const files = require('./core/import');      // read(text) -> { error } or data; plan(data) -> { players, games, known }; merge(data) -> error key or null

const MINUTES = 10;
const MAX_FAILS = 5;

let share = null; // { pin, fails, timer }
let ended = () => {};

function stop(how) {
  if (!share) return;
  clearTimeout(share.timer);
  share = null;
  if (how) ended(how);
}

function open() {
  stop();
  const pin = String(crypto.randomInt(1000000)).padStart(6, '0');
  share = { pin, fails: 0, timer: null };
  share.timer = setTimeout(() => stop('expired'), MINUTES * 60000);
  share.timer.unref();
  return { pin, ms: MINUTES * 60000 };
}

function close() {
  stop();
}

function onEnd(fn) {
  ended = fn;
}

function check(pin) {
  if (!share) return { status: 404, error: 'err.transferClosed' };
  const given = Buffer.from(typeof pin === 'string' ? pin : '');
  const right = Buffer.from(share.pin);
  const ok = given.length === right.length && crypto.timingSafeEqual(given, right);
  if (!ok) {
    share.fails += 1;
    if (share.fails >= MAX_FAILS) stop('failed');
    return { status: 403, error: 'err.transferPin' };
  }
  return null;
}

function routes(app) {
  // the pin is checked before the body is read, and the share of that moment is remembered for the handler
  const guard = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const bad = check(req.get('x-transfer-pin'));
    if (bad) {
      res.status(bad.status).json({ error: bad.error });
    } else {
      req.share = share;
      next();
    }
  };

  const body = express.text({ type: 'application/json', limit: '24mb' });

  // reading the body takes time: by now the share may have ended or be another one
  const stale = (req, res, next) => {
    if (share !== req.share) {
      res.status(404).json({ error: 'err.transferClosed' });
      return;
    }
    next();
  };

  app.get('/api/transfer', guard, (req, res) => {
    res.json(archive.dump());
    stop('sent');
  });

  app.post('/api/transfer/check', guard, body, stale, (req, res) => {
    const r = files.read(typeof req.body === 'string' ? req.body : '');
    if (r.error) {
      res.status(400).json({ error: r.error });
    } else {
      res.json({ ok: true, ...files.plan(r) });
    }
  });

  app.post('/api/transfer', guard, body, stale, (req, res) => {
    const r = files.read(typeof req.body === 'string' ? req.body : '');
    if (r.error) {
      res.status(400).json({ error: r.error });
      return;
    }
    const error = files.merge(r);
    if (error) {
      res.status(409).json({ error });
    } else {
      res.json({ ok: true });
      stop('received');
    }
  });

  app.use('/api/transfer', (err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'err.importBig' });
    } else {
      res.status(400).json({ error: 'err.importFile' });
    }
  });
}

module.exports = { open, close, onEnd, check, routes };
