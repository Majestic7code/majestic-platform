# MAJESTIC — Plataforma de Campanhas, Indicações e Governança

Plataforma Full Stack modular desenvolvida com React, TypeScript, Express, Tailwind CSS v4 e persistência ativa em **Firebase Firestore** com regras de segurança auditadas, acompanhada de migrations completas em **PostgreSQL** (`migrations/`).

## Estrutura do Projeto

- `src/domain/` — Lógica pura e testável (RBAC/Superadmin, campanhas, indicações antifraude, ledger de créditos imutável, reconciliação PIX e sanitização Zod/CSV).
- `src/components/` — Interface premium em azul-marinho, preto obsidiana e dourado (vitrine pública, rota `/indicar/:code`, painel do usuário, painel de moderadores e painel do SUPERADMIN).
- `src/lib/` — Integração Firebase, serviços Firestore transacionais e dados iniciais.
- `server.ts` / `server/pixGateways.ts` — Backend Express com rate limiting, headers de segurança e camada PIX desacoplada (Asaas, Efí Bank e Mercado Pago).
- `firestore.rules` / `firebase-blueprint.json` — Regras de segurança hardened e esquema de dados.
- `migrations/` — Esquema PostgreSQL completo (25 tabelas, RLS e triggers de imutabilidade).
- `tests/` — Testes automatizados cobrindo RBAC, Superadmin único, indicações, ledger e PIX.
- `.github/workflows/ci.yml` — Pipeline de integração contínua.

## Scripts Disponíveis

```bash
npm run dev           # Inicia o servidor Express + Vite na porta 3000
npm run typecheck     # Verificação rigorosa de tipagem TypeScript
npm run lint:rules    # Auditoria ESLint nas regras do Firestore
npm test              # Executa todos os testes automatizados (node:test)
npm run security:scan # Scanner local de segredos e arquivos .env
npm run build         # Build de produção do frontend
```

## Configuração Externa

Consulte `.env.example` e `docs/SECURITY_AUDIT_CHECKLIST.md` para detalhes de:
- Conexão com o repositório GitHub **https://github.com/Majestic7code/majestic-platform**
- Ativação opcional de login por E-mail/Senha no Firebase Console (Google Login já está ativo)
- Credenciais reais dos provedores PIX (Asaas, Efí Bank ou Mercado Pago)
