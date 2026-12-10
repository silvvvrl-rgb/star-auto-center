const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const sharp = require('sharp');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const db = require('./db');
const auth = require('./auth');

const UPLOADS = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas tentativas. Aguarde 15 minutos.' } });

router.post('/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT * FROM admin_users WHERE username=?').get(String(username || ''));
  let ok = false;
  try { ok = !!u && auth.verifyPassword(String(password || ''), u.password_hash); } catch { ok = false; }
  if (!ok) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
  res.cookie('sid', auth.createSession(u.id), { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: auth.TTL, path: '/' });
  res.json({ ok: true, username: u.username });
});
router.post('/logout', (req, res) => { auth.destroySession(req); res.clearCookie('sid', { path: '/' }); res.json({ ok: true }); });

router.use(auth.requireAdmin); // tudo abaixo exige autenticação

router.get('/me', (req, res) => res.json({ username: db.prepare('SELECT username FROM admin_users WHERE id=?').get(req.userId).username }));

router.post('/password', (req, res) => {
  const { current, next } = req.body || {};
  const u = db.prepare('SELECT * FROM admin_users WHERE id=?').get(req.userId);
  if (!auth.verifyPassword(String(current || ''), u.password_hash)) return res.status(400).json({ error: 'Senha atual incorreta.' });
  if (String(next || '').length < 10) return res.status(400).json({ error: 'A nova senha precisa ter ao menos 10 caracteres.' });
  db.prepare('UPDATE admin_users SET password_hash=? WHERE id=?').run(auth.hashPassword(next), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  res.clearCookie('sid', { path: '/' });
  res.json({ ok: true });
});

// CRUD genérico (tabelas e colunas fixas: sem risco de injeção)
const NUM = new Set(['duration_min', 'position', 'active', 'rating']);
function pick(cols, body) {
  const o = {};
  for (const c of cols) {
    if (body[c] === undefined) continue;
    let v = body[c];
    if (NUM.has(c)) { v = Number(v); if (!Number.isFinite(v)) throw new Error(`Campo inválido: ${c}`); }
    else v = String(v).slice(0, 2000);
    o[c] = v;
  }
  return o;
}
function crud(table, cols, required) {
  router.get(`/${table}`, (q, s) => s.json(db.prepare(`SELECT * FROM ${table} ORDER BY position,id`).all()));
  router.post(`/${table}`, (req, res) => {
    try {
      const o = pick(cols, req.body || {});
      if (required.some((k) => !o[k])) return res.status(400).json({ error: 'Preencha os campos obrigatórios.' });
      const k = Object.keys(o);
      const id = db.prepare(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).run(...Object.values(o)).lastInsertRowid;
      res.status(201).json(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.put(`/${table}/:id`, (req, res) => {
    try {
      const o = pick(cols, req.body || {}); const k = Object.keys(o);
      if (!k.length) return res.status(400).json({ error: 'Nada para atualizar.' });
      const r = db.prepare(`UPDATE ${table} SET ${k.map((c) => c + '=?').join(',')} WHERE id=?`).run(...Object.values(o), req.params.id);
      if (!r.changes) return res.status(404).json({ error: 'Não encontrado.' });
      res.json(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(req.params.id));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  router.delete(`/${table}/:id`, (req, res) => {
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(req.params.id);
    res.json({ ok: true });
  });
}
crud('services', ['name', 'description', 'duration_min', 'price_text', 'icon', 'image', 'position', 'active'], ['name']);
crud('gallery', ['title', 'caption', 'image', 'position'], ['image']);
crud('reviews', ['author', 'rating', 'text', 'position', 'active'], ['author', 'text']);

// Textos e dados da empresa (inclui configurações "setting.*")
router.get('/content', (q, s) => { const o = {}; db.prepare('SELECT key,value FROM content').all().forEach((r) => { o[r.key] = r.value; }); s.json(o); });
router.put('/content', (req, res) => {
  const up = db.prepare('INSERT INTO content(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => {
    for (const [k, v] of Object.entries(req.body || {})) if (/^[a-z0-9_.]{1,60}$/.test(k)) up.run(k, String(v).slice(0, 5000));
  })();
  res.json({ ok: true });
});

// Horário de funcionamento
router.get('/hours', (q, s) => s.json(db.prepare('SELECT * FROM business_hours ORDER BY weekday').all()));
router.put('/hours', (req, res) => {
  const rows = Array.isArray(req.body) ? req.body : [];
  const ok = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (rows.length !== 7 || rows.some((r) => !ok(r.open) || !ok(r.close) || (!r.closed && r.open >= r.close)))
    return res.status(400).json({ error: 'Horários inválidos.' });
  const up = db.prepare('UPDATE business_hours SET open=?,close=?,closed=? WHERE weekday=?');
  db.transaction(() => rows.forEach((r) => up.run(r.open, r.close, r.closed ? 1 : 0, Number(r.weekday))))();
  res.json({ ok: true });
});

// Bloqueios (dia inteiro se "time" vazio)
router.get('/blocked', (q, s) => s.json(db.prepare('SELECT * FROM blocked_slots ORDER BY date,time').all()));
router.post('/blocked', (req, res) => {
  const { date, time, reason } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || (time && !/^\d{2}:\d{2}$/.test(time))) return res.status(400).json({ error: 'Data ou hora inválida.' });
  const id = db.prepare('INSERT INTO blocked_slots(date,time,reason) VALUES(?,?,?)').run(date, time || null, String(reason || '').slice(0, 200)).lastInsertRowid;
  res.status(201).json({ id: Number(id) });
});
router.delete('/blocked/:id', (req, res) => { db.prepare('DELETE FROM blocked_slots WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// Agendamentos
router.get('/appointments', (req, res) => {
  const { status, from, to } = req.query;
  const w = []; const p = [];
  if (['pending', 'confirmed', 'cancelled'].includes(status)) { w.push('status=?'); p.push(status); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(from || '')) { w.push('date>=?'); p.push(from); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(to || '')) { w.push('date<=?'); p.push(to); }
  res.json(db.prepare(`SELECT * FROM appointments ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY date,time`).all(...p));
});
router.patch('/appointments/:id', (req, res) => {
  const { status } = req.body || {};
  if (!['pending', 'confirmed', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Status inválido.' });
  const r = db.prepare('UPDATE appointments SET status=? WHERE id=?').run(status, req.params.id);
  r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'Não encontrado.' });
});
router.delete('/appointments/:id', (req, res) => { db.prepare('DELETE FROM appointments WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// Upload de imagens: validadas e reprocessadas pelo sharp (descarta o que não for imagem real)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Envie um arquivo.' });
  try {
    const name = crypto.randomBytes(12).toString('hex') + '.webp';
    await sharp(req.file.buffer).rotate().resize({ width: 1920, withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(UPLOADS, name));
    res.status(201).json({ url: '/uploads/' + name });
  } catch { res.status(400).json({ error: 'Arquivo de imagem inválido.' }); }
});
module.exports = router;
