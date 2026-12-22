# MAJESTIC — Plataforma de Rifas Online

Aplicação Full Stack modular em **Node.js (>=20)**, **Express**, **React 19**, **Vite**, **Tailwind CSS v4** e persistência exclusiva em **Firebase Firestore**.

## Arquitetura

- `src/domain/` — Regras puras testáveis (RBAC/Superadmin, rifas, reservas, CPF, slug, upload, indicações, ledger imutável, PIX e sanitização).
- `src/components/` — Loja pública (`StorefrontHome`, `RaffleDetailView`, `CheckoutView`, `ConsumerAccountView`) e CMS administrativo (`src/components/workspace/`).
- `server.ts` / `server/firestoreRest.ts` / `server/mercadoPago.ts` / `server/firebaseServiceAuth.ts` — Servidor Express compilado para `dist-server/server.js`, sem banco em memória, usando transações REST do Firestore e integração PIX oficial exclusiva do Mercado Pago. Consulte `docs/MERCADO_PAGO_SETUP.md`.
- `firestore.rules` / `storage.rules` / `firebase-blueprint.json` — Regras de segurança prontas para publicação.
- `render.yaml` — Blueprint de deploy para o Render.
- `.github/workflows/ci.yml` — Pipeline CI (`npm ci`, typecheck, ESLint, testes, `npm audit`, secret scan, build e smoke test).

## Scripts Node.js

```bash
npm ci                # Instalação determinística via package-lock.json
npm run dev           # Desenvolvimento (Express + Vite middleware)
npm run typecheck     # Verificação TypeScript (tsc --noEmit)
npm run lint:rules    # ESLint nas regras do Firestore
npm test              # Testes automatizados (node:test)
npm run security:scan # Scanner local de segredos e arquivos .env
npm run build         # Build de produção: cliente (dist/) + servidor (dist-server/server.js)
npm start             # Executa o servidor de produção puro (node dist-server/server.js)
```

## Deploy no Render

O arquivo `render.yaml` já está configurado com:
- **Runtime:** Node (`22`)
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **NODE_ENV:** `production` (o servidor usa `process.env.PORT` e escuta em `0.0.0.0`)

Consulte `.env.example` para todas as variáveis de ambiente e `docs/SECURITY_AUDIT_CHECKLIST.md` para as pendências obrigatórias antes de liberar pagamentos reais (ativação do bucket Firebase Storage + `storage.rules`, domínios autorizados no Firebase Auth, homologação PIX e credencial de servidor Firebase Admin SDK para baixa automática de webhooks).
