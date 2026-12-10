const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new Database(path.join(dir, 'star.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', duration_min INTEGER DEFAULT 60,
  price_text TEXT DEFAULT '', icon TEXT DEFAULT '', image TEXT DEFAULT '', position INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS content (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY, title TEXT DEFAULT '', caption TEXT DEFAULT '', image TEXT NOT NULL, position INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, author TEXT NOT NULL, rating INTEGER DEFAULT 5, text TEXT NOT NULL,
  position INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS business_hours (
  weekday INTEGER PRIMARY KEY, open TEXT NOT NULL, close TEXT NOT NULL, closed INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS blocked_slots (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, time TEXT, reason TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY, service_id INTEGER REFERENCES services(id) ON DELETE SET NULL, service_name TEXT NOT NULL,
  customer_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT DEFAULT '',
  vehicle_make TEXT NOT NULL, vehicle_model TEXT NOT NULL, vehicle_year INTEGER, plate TEXT DEFAULT '',
  notes TEXT DEFAULT '', date TEXT NOT NULL, time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_appt_date ON appointments(date, time);
`);

// Valores iniciais (todos editáveis pelo proprietário). Só entram se a tabela estiver vazia.
if (!db.prepare('SELECT 1 FROM content LIMIT 1').get()) {
  const c = db.prepare('INSERT INTO content(key,value) VALUES(?,?)');
  Object.entries({
    company_name: 'Star Auto Center',
    hero_title: 'Cuidado de especialista para o seu carro',
    hero_subtitle: 'Diagnóstico preciso, peças de qualidade e transparência em cada etapa.',
    about_title: 'Sobre a Star Auto Center',
    about_text: 'Edite este texto no painel do proprietário.',
    phone: '', whatsapp: '', email: '', address: '', map_embed_url: '',
    instagram: '', 'setting.slot_minutes': '60', 'setting.capacity': '1',
    'setting.min_advance_hours': '2', 'setting.max_days_ahead': '60'
  }).forEach(([k, v]) => c.run(k, v));
}
if (!db.prepare('SELECT 1 FROM business_hours LIMIT 1').get()) {
  const h = db.prepare('INSERT INTO business_hours VALUES(?,?,?,?)');
  for (let d = 0; d < 7; d++) h.run(d, '08:00', d === 6 ? '12:00' : '18:00', d === 0 ? 1 : 0);
}
if (!db.prepare('SELECT 1 FROM services LIMIT 1').get()) {
  const s = db.prepare('INSERT INTO services(name,description,duration_min,position) VALUES(?,?,?,?)');
  [['Revisão completa', 'Inspeção de itens de segurança e desempenho.', 120],
   ['Troca de óleo e filtros', 'Óleo adequado ao seu motor.', 60],
   ['Freios e suspensão', 'Diagnóstico e reparo.', 120],
   ['Diagnóstico eletrônico', 'Leitura de falhas com scanner.', 60]]
    .forEach((x, i) => s.run(x[0], x[1], x[2], i));
}
module.exports = db;
