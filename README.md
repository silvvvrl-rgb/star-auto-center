# Star Auto Center

Site + agendamento + painel do proprietário (Node.js, Express, SQLite).

## Rodar no seu computador
1. Instale o Node.js 20.12 ou superior (nodejs.org).
2. Na pasta do projeto: `npm install`
3. Copie `.env.example` para `.env` (opcional: defina ADMIN_PASSWORD com 10+ caracteres).
4. `npm start`
5. Site: http://localhost:3000 · Painel: http://localhost:3000/admin/ (usuário `star.auto`).
   Sem ADMIN_PASSWORD no .env, a senha temporária aparece UMA vez no terminal.

## Publicar na internet
Use um servidor com Node (VPS, Render, Railway, Fly.io) com disco persistente para as pastas `data/` e `uploads/`,
`NODE_ENV=production` e HTTPS (o cookie de login só é enviado por HTTPS em produção).
Faça backup periódico de `data/star.db` e `uploads/`.
