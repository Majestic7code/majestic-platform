# Checklist de Auditoria de Segurança e Produção — MAJESTIC

Última atualização: 2026-12-22

## Verificações Automatizadas (CI)
- `npm ci` — instalação determinística via `package-lock.json`
- `npm run typecheck` — verificação estrita TypeScript (`tsc --noEmit`)
- `npm run lint:rules` — `@firebase/eslint-plugin-security-rules` sobre `firestore.rules`
- `npm test` — testes unitários e de integração (`node:test` via `tsx`) incluindo fluxo Mercado Pago PIX, assinatura `x-signature`, conciliação, exceção pós-expiração e idempotência
- `npm audit --audit-level=high` — auditoria de vulnerabilidades em dependências
- `npm run security:scan` — varredura contra vazamento de chaves/tokens (`MP_ACCESS_TOKEN`, `APP_USR-*`, chaves privadas, `.env`)
- `npm run build` — build completo cliente (`dist/`) + servidor (`dist-server/server.js`)

## Pontos Críticos de Segurança & Pendências Externas
- **Integração PIX exclusiva Mercado Pago:** adaptadores legados (`Asaas`, `Efí Bank`) e gerador local de QR Code fictício foram removidos. Quando `MP_ACCESS_TOKEN` não está configurado, o checkout retorna `HTTP 503 (MP_NOT_CONFIGURED)`.
- **Assinatura e verificação dupla do webhook:** `/api/pix/webhooks/mercadopago` valida `x-signature` via HMAC-SHA256 (`timingSafeEqualHex`) e consulta diretamente `GET /v1/payments/{id}` antes de confirmar pedidos.
- **Baixa definitiva no Firestore (`FIREBASE_SERVICE_ACCOUNT_JSON`):** sem conta de serviço configurada no servidor (Render), o webhook valida a assinatura e responde explicitamente `HTTP 501 (SERVER_ADMIN_AUTH_MISSING)`.
- **Proteção contra dupla venda:** pagamentos aprovados após expiração cujas cotas já foram adquiridas por outro comprador **não sobrescrevem** o número vendido; geram exceção auditável em `payment_exceptions` (`needs_refund_or_review`).
- **Indicações e créditos:** recompensas são lançadas no `credit_ledger` imutável **somente após pagamento aprovado** e com chave idempotente (`ref_order_<orderId>`).
- **Conformidade regulatória:** confirmar expressamente autorização legal e elegibilidade da conta `METALBRAS METALURGICA LTDA` (CNPJ `52.858.764/0001-16`) nos termos do Mercado Pago antes de usar `MP_ENVIRONMENT=production`.
- **Firebase Storage (`storage.rules`):** inicializar o bucket no Firebase Console e publicar `storage.rules` para habilitar uploads reais de imagens do CMS.
