try { process.loadEnvFile(); } catch { /* sem .env */ }
const express = require('express');
const helmet = require('helmet');
const path = require('path');
const auth = require('./auth');

auth.ensureAdmin();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"],
    styleSrc: ["'self'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:'], frameSrc: ["'self'", 'https://www.google.com'], objectSrc: ["'none'"], frameAncestors: ["'self'"]
  } },
  crossOriginEmbedderPolicy: false
}));
app.use(express.json({ limit: '100kb' }));

// Proteção CSRF: mutações exigem cabeçalho customizado (navegadores bloqueiam isso entre origens) + cookie SameSite=Strict
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('x-requested-with') !== 'fetch') return res.status(403).json({ error: 'Requisição inválida.' });
  next();
});
app.use('/api', require('./routes-public'));
app.use('/api/admin', require('./routes-admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { maxAge: '30d', immutable: true }));
app.use('/admin', express.static(path.join(__dirname, '..', 'admin')));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Erro interno.' }); });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Star Auto Center em http://localhost:${port}`));
