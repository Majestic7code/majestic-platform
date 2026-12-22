# Guia de Configuração — Mercado Pago PIX Oficial (MAJESTIC PLATFORM)

Este guia descreve como configurar a integração PIX oficial do **Mercado Pago** no ambiente de produção (**Render**) e em testes.

---

## 1. Aviso Obrigatório de Conformidade Comercial

Conta recebedora prevista de referência (nunca gravada em código como credencial):
- **Razão social:** METALBRAS METALURGICA LTDA
- **CNPJ:** 52.858.764/0001-16
- **Instituição financeira:** Mercado Pago (Agência `0001`)

> **Atenção:** Os Termos de Uso e políticas de atividades proibidas do Mercado Pago no Brasil **proíbem o uso de ferramentas de pagamento (PIX, QR Code, link) para rifas ou sorteios particulares sem autorização legal expressa** (ex.: instituição beneficente autorizada ou operação regulada pela SPA/Ministério da Fazenda).
> A plataforma mantém trava de conformidade no servidor e nas regras do Firestore (`complianceApproved` e `livePaymentsEnabled`) para impedir cobranças em produção sem habilitação formal. Confirme expressamente com o jurídico e com o suporte comercial do Mercado Pago antes de ativar `MP_ENVIRONMENT=production`.

---

## 2. Onde obter as credenciais no Mercado Pago

1. Acesse [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app) com a conta da empresa.
2. Crie uma aplicação (ex.: **MAJESTIC PLATFORM**) para **Checkout Transparente / API de Pagamentos**.
3. Em **Credenciais de Teste**: copie `Access Token` e `Public Key` para homologação (`MP_ENVIRONMENT=test`).
4. Em **Credenciais de Produção** (somente após aprovação comercial): copie `Access Token` e `Public Key` para produção (`MP_ENVIRONMENT=production`).
5. Em **Webhooks** → **Configurar notificações**:
   - **URL de produção:** `https://<SEU-DOMINIO-RENDER>/api/pix/webhooks/mercadopago`
   - **Eventos:** marque **Pagamentos (`payment`)**.
   - Salve e copie a **Assinatura secreta** gerada → defina como `MP_WEBHOOK_SECRET`.

---

## 3. Variáveis de Ambiente no Render (Nunca commitar no GitHub)

| Variável | Descrição | Ambiente |
|---|---|---|
| `MP_ENVIRONMENT` | `test` ou `production` | Obrigatória |
| `MP_ACCESS_TOKEN` | Access Token do Mercado Pago (`Bearer`) | Secreta (servidor) |
| `MP_PUBLIC_KEY` | Public Key da aplicação Mercado Pago | Pública (opcional) |
| `MP_WEBHOOK_SECRET` | Assinatura secreta para validar `x-signature` (HMAC-SHA256) | Secreta (servidor) |
| `MP_NOTIFICATION_URL` | `https://<dominio>/api/pix/webhooks/mercadopago` | Recomendada |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON em linha única da conta de serviço do Firebase para baixa definitiva via webhook e conciliação | Secreta (servidor) |

> Nenhuma credencial `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` ou `FIREBASE_SERVICE_ACCOUNT_JSON` deve ser prefixada com `VITE_`.

---

## 4. Fluxo Oficial Implementado

1. **Criação da cobrança (`POST /api/orders` / `POST /api/pix/payments`):**
   - Valida rifa, CPF, disponibilidade dos números e recalcula o total em BRL exclusivamente no servidor.
   - Chama `POST https://api.mercadopago.com/v1/payments` com `payment_method_id: "pix"`, `X-Idempotency-Key` único, `external_reference`, `date_of_expiration` e `notification_url`.
   - Salva `mpPaymentId`, `qr_code` (Copia e Cola), `qr_code_base64` e expiração no Firestore.
   - Se `MP_ACCESS_TOKEN` estiver ausente, retorna `HTTP 503 (MP_NOT_CONFIGURED)` — **não gera QR Code fictício**.
2. **Webhook oficial (`POST /api/pix/webhooks/mercadopago`):**
   - Valida o header `x-signature` (`ts=...,v1=...`) via HMAC-SHA256 usando o manifesto `id:{data.id_lowercase};request-id:{x-request-id};ts:{ts};`.
   - **Nunca confia** no valor/status enviado no corpo do webhook: sempre consulta `GET /v1/payments/{id}`.
   - Confere `external_reference`, `currency_id === "BRL"`, `transaction_amount` exato e idempotência (`processedEventIds`).
   - Se o pagamento for aprovado após expiração e outro comprador já tiver adquirido os números, **não faz dupla venda**: registra em `payment_exceptions` (`needs_refund_or_review`).
   - Concede créditos de indicação no `credit_ledger` **somente após pagamento aprovado** e com chave idempotente.
3. **Conciliação (`POST /api/admin/mp/reconcile` e rotina automática opcional):**
   - Consulta pedidos `awaiting_payment` diretamente em `GET /v1/payments/{id}` caso algum webhook não chegue.
   - A rotina periódica (2 min) só inicia automaticamente quando `MP_ACCESS_TOKEN` **e** `FIREBASE_SERVICE_ACCOUNT_JSON` estão configurados.
4. **Diagnóstico Admin:**
   - Acesse **Painel Administrativo → Mercado Pago / PIX** para conferir status booleano das variáveis, ping na API, URL de webhook, últimos webhooks, exceções e acionar conciliação manual.

---

## 5. Checklist de Validação Real Antes de Produção

- [ ] Confirmação jurídica/comercial da atividade de rifas junto ao Mercado Pago.
- [ ] `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_WEBHOOK_SECRET`, `MP_NOTIFICATION_URL` e `FIREBASE_SERVICE_ACCOUNT_JSON` configurados no Render.
- [ ] Emissão real de 1 cobrança PIX em `MP_ENVIRONMENT=test` validando QR Code e Copia e Cola.
- [ ] Recebimento real de webhook no Render com assinatura `x-signature` válida.
- [ ] Confirmação persistida no Firestore (`raffle_orders.status == "paid"` e cotas marcadas como `"sold"`).
- [ ] Teste de webhook duplicado sem duplicar venda nem créditos de indicação.
- [ ] Teste de conciliação em pedido pendente.
