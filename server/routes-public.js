const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const db = require('./db');
const { slotsFor } = require('./slots');

router.get('/public', (req, res) => {
  const content = {};
  db.prepare('SELECT key,value FROM content').all().forEach((r) => { if (!r.key.startsWith('setting.')) content[r.key] = r.value; });
  res.set('Cache-Control', 'no-cache');
  res.json({
    content,
    services: db.prepare('SELECT id,name,description,duration_min,price_text,icon,image FROM services WHERE active=1 ORDER BY position,id').all(),
    gallery: db.prepare('SELECT id,title,caption,image FROM gallery ORDER BY position,id').all(),
    reviews: db.prepare('SELECT id,author,rating,text FROM reviews WHERE active=1 ORDER BY position,id').all(),
    hours: db.prepare('SELECT weekday,open,close,closed FROM business_hours ORDER BY weekday').all()
  });
});

router.get('/availability', (req, res) => res.json({ date: req.query.date, slots: slotsFor(String(req.query.date || '')) }));

const limiter = rateLimit({ windowMs: 3600e3, limit: 15, standardHeaders: true, legacyHeaders: false, message: { error: 'Muitas solicitações. Tente mais tarde.' } });
const str = (v, max) => String(v ?? '').trim().slice(0, max);

router.post('/appointments', limiter, (req, res) => {
  const b = req.body || {};
  const phone = str(b.phone, 30).replace(/\D/g, '');
  const year = b.vehicle_year ? Number(b.vehicle_year) : null;
  const a = {
    customer_name: str(b.customer_name, 80), phone, email: str(b.email, 120),
    vehicle_make: str(b.vehicle_make, 40), vehicle_model: str(b.vehicle_model, 60),
    plate: str(b.plate, 10).toUpperCase(), notes: str(b.notes, 500), date: str(b.date, 10), time: str(b.time, 5)
  };
  const err =
    a.customer_name.length < 2 ? 'Informe seu nome.' :
    phone.length < 10 || phone.length > 13 ? 'Telefone inválido.' :
    a.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.email) ? 'E-mail inválido.' :
    !a.vehicle_make || !a.vehicle_model ? 'Informe marca e modelo do veículo.' :
    year !== null && !(year >= 1950 && year <= new Date().getFullYear() + 1) ? 'Ano do veículo inválido.' : null;
  if (err) return res.status(400).json({ error: err });

  const service = db.prepare('SELECT id,name FROM services WHERE id=? AND active=1').get(Number(b.service_id));
  if (!service) return res.status(400).json({ error: 'Serviço inválido.' });

  // Transação síncrona: impede dois clientes no mesmo horário.
  const book = db.transaction(() => {
    const slot = slotsFor(a.date).find((s) => s.time === a.time);
    if (!slot || !slot.available) return null;
    return db.prepare(`INSERT INTO appointments(service_id,service_name,customer_name,phone,email,vehicle_make,vehicle_model,vehicle_year,plate,notes,date,time)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(service.id, service.name, a.customer_name, a.phone, a.email, a.vehicle_make, a.vehicle_model, year, a.plate, a.notes, a.date, a.time).lastInsertRowid;
  });
  const id = book();
  if (!id) return res.status(409).json({ error: 'Este horário não está mais disponível. Escolha outro.' });
  res.status(201).json({ id: Number(id), status: 'pending' });
});
module.exports = router;
