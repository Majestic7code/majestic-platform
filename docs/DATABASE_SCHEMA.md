# Arquitetura de Banco de Dados — MAJESTIC

A plataforma mantém persistência ativa em **Firebase Firestore (Enterprise Edition)** no ambiente atual com regras de segurança auditadas (`firestore.rules` + `firebase-blueprint.json`), e inclui o esquema relacional completo e versionado em **PostgreSQL** (`migrations/001_initial_schema.sql` e `migrations/002_rls_and_functions.sql`) para implantações futuras em Cloud SQL ou Supabase.

## Garantias de Integridade

- **SUPERADMIN único**: índice único parcial `ux_single_superadmin` no PostgreSQL e verificação por e-mail verificado (`majestic7code@gmail.com`) + trava de imutabilidade no Firestore.
- **Ledger imutável**: `credit_ledger` e `audit_logs` bloqueiam `UPDATE` e `DELETE` tanto nas regras do Firestore quanto por trigger SQL.
- **Prevenção de saldo negativo**: `CHECK (available_credits >= 0)` no PostgreSQL e conservação atômica de saldo nas regras do Firestore.
- **Antifraude em indicações**: `CHECK (referrer_id <> referred_id)`, `UNIQUE (campaign_id, referred_id)` e chaves de idempotência.
- **Isolamento de PII**: e-mail e telefone ficam segregados em `users/{uid}/private/info`.

## Estratégia de Backup e Retenção

- **Backups diários automáticos**: snapshot gerenciado com retenção mínima de 30 dias (Point-in-Time Recovery recomendado para produção).
- **Retenção de auditoria**: mínimo de 5 anos para `audit_logs`, `credit_ledger` e registros financeiros (`orders`, `payments`, `refunds`).
- **Recuperação**: validar restauração trimestralmente em ambiente de homologação isolado.
