# Relatório de Segurança e Verificações — MAJESTIC

## Salvaguardas Implementadas

1. **Conta SUPERADMIN única e protegida**: somente `majestic7code@gmail.com` com `email_verified == true` acessa privilégios de proprietário. Não há elevação de privilégios pelo navegador.
2. **RBAC Granular (15 permissões)**: moderadores possuem apenas os módulos autorizados e não conseguem conceder permissões superiores ou alterar as próprias regras.
3. **Isolamento de PII**: `users/{uid}/private/info` bloqueado para terceiros e para listagens em massa.
4. **Ledger e Auditoria Imutáveis**: `update` e `delete` proibidos para todas as contas em `credit_ledger` e `audit_logs`.
5. **Segurança Financeira PIX**: HMAC-SHA256 com comparação em tempo constante (`timingSafeEqualHex`), idempotência por `eventId`, conferência de valor e expiração, e bloqueio no servidor para campanhas sem documentação aprovada.
6. **Sanitização**: proteção contra URLs perigosas (`javascript:` / `data:`) e neutralização de fórmulas em exportação CSV.
7. **Pipeline CI e Scanner de Segredos**: workflow `.github/workflows/ci.yml` e script `scripts/secret-scan.mjs`.

## Pendências Externas para Produção

- **GitHub (`Majestic7code/majestic-platform`)**: conectar a conta GitHub no painel do AI Studio para sincronizar/publicar o código no repositório.
- **Autenticação por E-mail/Senha**: ativar o provedor `Email/Password` no Firebase Console caso deseje utilizar cadastro por senha além do Login com Google já ativo.
- **Gateways PIX**: homologar conta jurídica/atividade e configurar variáveis reais (`ASAAS_*`, `EFI_*` ou `MERCADOPAGO_*`) no ambiente do servidor antes de habilitar cobranças.
- **PostgreSQL / Supabase (opcional)**: aplicar `migrations/001_initial_schema.sql` e `002_rls_and_functions.sql` caso opte por migrar do Firestore para banco relacional dedicado.
