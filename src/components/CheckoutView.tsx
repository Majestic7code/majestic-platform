import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RefreshCw,
  ShieldAlert,
  Ticket,
  XCircle,
} from 'lucide-react';
import {
  formatBrlFromCents,
  formatCpf,
  formatTicketNumber,
  isValidCpf,
  type RaffleOrder,
} from '../domain/raffles';
import type { MpPaymentStatus } from '../domain/pix';
import { useAuth } from '../context/AuthContext';
import {
  getOrCreateHolderKey,
  saveLocalSessionOrder,
  type ActiveReservationCart,
} from '../lib/holderKey';

function formatCountdown(expiresIso: string): string {
  const diffMs = new Date(expiresIso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return '00:00';
  const totalSec = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface PublicMpConfig {
  enabled: boolean;
  configured: boolean;
  webhookConfigured: boolean;
  environment: 'test' | 'production';
  missingVars: string[];
  policyNotice: string;
}

interface LiveOrderStatus {
  orderId: string;
  status: RaffleOrder['status'];
  paymentStatus: MpPaymentStatus;
  mpPaymentId?: string;
  mpEnvironment?: 'test' | 'production';
  mpStatusDetail?: string;
  paymentExceptionReason?: string;
  updatedAt?: string;
}

const PAYMENT_STATUS_META: Record<
  MpPaymentStatus,
  { label: string; tone: string; description: string }
> = {
  pending: {
    label: 'Aguardando pagamento PIX',
    tone: 'border-amber-400/35 bg-amber-500/10 text-amber-100',
    description: 'Assim que o banco confirmar o PIX, o Mercado Pago notificará automaticamente este pedido.',
  },
  approved: {
    label: 'Pagamento confirmado',
    tone: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100',
    description: 'Pagamento verificado diretamente na API do Mercado Pago. Suas cotas estão garantidas!',
  },
  rejected: {
    label: 'Pagamento recusado',
    tone: 'border-rose-400/40 bg-rose-500/10 text-rose-100',
    description: 'O Mercado Pago recusou este pagamento. Tente gerar uma nova cobrança ou contate seu banco.',
  },
  cancelled: {
    label: 'Pagamento cancelado',
    tone: 'border-rose-400/35 bg-rose-500/10 text-rose-100',
    description: 'Esta cobrança PIX foi cancelada antes da confirmação.',
  },
  refunded: {
    label: 'Pagamento estornado',
    tone: 'border-rose-400/35 bg-rose-500/10 text-rose-100',
    description: 'O valor desta cobrança foi estornado pelo Mercado Pago.',
  },
  expired: {
    label: 'Cobrança expirada',
    tone: 'border-white/20 bg-white/5 text-[#CBD5E1]',
    description: 'O prazo de pagamento desta reserva expirou. Se já pagou, aguarde conciliação ou acione o suporte.',
  },
};

export function CheckoutView({
  cart,
  pendingOrder,
  pendingReferralCode,
  onOrderCreated,
  onBack,
  onOpenAccount,
  onNotify,
}: {
  cart: ActiveReservationCart | null;
  pendingOrder: RaffleOrder | null;
  pendingReferralCode: string | null;
  onOrderCreated: (order: RaffleOrder) => void;
  onBack: () => void;
  onOpenAccount: () => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const { firebaseUser, profile, privateInfo } = useAuth();
  const holderKey = useMemo(() => getOrCreateHolderKey(), []);
  const [name, setName] = useState(profile?.displayName || '');
  const [cpf, setCpf] = useState('');
  const [phone, setPhone] = useState(privateInfo?.phone || '');
  const [email, setEmail] = useState(privateInfo?.email || firebaseUser?.email || '');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState('15:00');
  const [qrFallbackUrl, setQrFallbackUrl] = useState<string>('');
  const [copiedPix, setCopiedPix] = useState(false);
  const [mpConfig, setMpConfig] = useState<PublicMpConfig | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveOrderStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const activeOrder = pendingOrder;
  const pixCopyCode = activeOrder?.mpQrCode || activeOrder?.pixCode || '';
  const officialQrDataUri = activeOrder?.mpQrCodeBase64
    ? `data:image/png;base64,${activeOrder.mpQrCodeBase64}`
    : qrFallbackUrl;

  useEffect(() => {
    let mounted = true;
    fetch('/api/config/public')
      .then((r) => r.json())
      .then((d: { mercadoPago?: PublicMpConfig }) => {
        if (mounted && d.mercadoPago) setMpConfig(d.mercadoPago);
      })
      .catch(() => {
        if (mounted) setMpConfig(null);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (profile?.displayName && !name) setName(profile.displayName);
    if ((privateInfo?.email || firebaseUser?.email) && !email) {
      setEmail(privateInfo?.email || firebaseUser?.email || '');
    }
    if (privateInfo?.phone && !phone) setPhone(privateInfo.phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, privateInfo, firebaseUser]);

  const timerTarget = activeOrder?.mpExpiresAt || activeOrder?.expiresAt || cart?.reservedUntil || '';
  useEffect(() => {
    if (!timerTarget) return;
    setCountdown(formatCountdown(timerTarget));
    const timer = window.setInterval(() => {
      setCountdown(formatCountdown(timerTarget));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timerTarget]);

  // Only render client-side QR matrix from an authoritative Mercado Pago qr_code string
  // when Mercado Pago did not already attach qr_code_base64. Never invent fake codes.
  useEffect(() => {
    if (activeOrder?.mpQrCodeBase64 || !activeOrder?.mpQrCode) {
      setQrFallbackUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeOrder.mpQrCode, {
      margin: 2,
      width: 240,
      color: { dark: '#05070B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrFallbackUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrFallbackUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrder?.mpQrCode, activeOrder?.mpQrCodeBase64]);

  const pollOrderStatus = useCallback(async () => {
    if (!activeOrder) return;
    setCheckingStatus(true);
    try {
      const headers: Record<string, string> = { 'x-holder-key': holderKey };
      if (firebaseUser) {
        try {
          headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
        } catch {
          // Proceed with holder-key header
        }
      }
      const res = await fetch(`/api/orders/${encodeURIComponent(activeOrder.id)}/status`, {
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as LiveOrderStatus;
      setLiveStatus(data);
    } catch {
      // Silent transient polling retry
    } finally {
      setCheckingStatus(false);
    }
  }, [activeOrder, firebaseUser, holderKey]);

  const currentPaymentStatus: MpPaymentStatus =
    liveStatus?.paymentStatus ||
    activeOrder?.paymentStatus ||
    (activeOrder?.status === 'paid'
      ? 'approved'
      : activeOrder?.status === 'expired'
        ? 'expired'
        : activeOrder?.status === 'cancelled'
          ? 'cancelled'
          : activeOrder?.status === 'refunded'
            ? 'refunded'
            : activeOrder?.status === 'rejected'
              ? 'rejected'
              : 'pending');

  const isException =
    (liveStatus?.status || activeOrder?.status) === 'needs_refund_or_review';

  // Automatic status polling every 10s while awaiting real payment confirmation
  useEffect(() => {
    if (!activeOrder || currentPaymentStatus !== 'pending') return;
    const interval = window.setInterval(() => {
      void pollOrderStatus();
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [activeOrder, currentPaymentStatus, pollOrderStatus]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cart) return;
    setFormError(null);

    if (mpConfig && !mpConfig.enabled) {
      setFormError(
        'O pagamento via PIX (Mercado Pago) ainda não está habilitado neste ambiente. Configure as credenciais oficiais no servidor.',
      );
      return;
    }

    if (!isValidCpf(cpf)) {
      setFormError('CPF inválido. Confira os 11 dígitos informados.');
      return;
    }
    if (!acceptedTerms) {
      setFormError('Aceite os termos e o regulamento para gerar seu pedido.');
      return;
    }

    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseUser) {
        try {
          headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
        } catch {
          // Proceed cleanly; server verifies if token is required
        }
      }
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          raffleId: cart.raffleId,
          numbers: cart.numbers,
          holderKey,
          buyerUid: firebaseUser?.uid,
          buyerName: name.trim(),
          buyerCpf: cpf,
          buyerPhone: phone.trim(),
          buyerEmail: email.trim(),
          acceptedTerms: true,
          referralCode: pendingReferralCode || undefined,
        }),
      });
      const body = (await res.json()) as { order?: RaffleOrder; error?: string; code?: string };
      if (!res.ok || !body.order) {
        throw new Error(body.error || 'Não foi possível criar a cobrança PIX no Mercado Pago.');
      }
      saveLocalSessionOrder({
        id: body.order.id,
        raffleId: body.order.raffleId,
        raffleTitle: body.order.raffleTitle,
        buyerName: body.order.buyerName,
        buyerEmail: body.order.buyerEmail,
        numbers: body.order.numbers,
        unitPriceCents: body.order.unitPriceCents,
        totalCents: body.order.totalCents,
        status: body.order.status,
        paymentProvider: body.order.paymentProvider,
        paymentStatus: body.order.paymentStatus,
        mpPaymentId: body.order.mpPaymentId,
        mpQrCode: body.order.mpQrCode,
        mpQrCodeBase64: body.order.mpQrCodeBase64,
        mpEnvironment: body.order.mpEnvironment,
        mpExpiresAt: body.order.mpExpiresAt,
        isSandbox: body.order.isSandbox,
        externalTxId: body.order.externalTxId,
        pixCode: body.order.pixCode,
        expiresAt: body.order.expiresAt,
        createdAt: body.order.createdAt,
      });
      onOrderCreated(body.order);
      onNotify('success', 'Cobrança PIX oficial gerada via Mercado Pago.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao finalizar checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixCopyCode) return;
    try {
      await navigator.clipboard.writeText(pixCopyCode);
      setCopiedPix(true);
      onNotify('success', 'Código PIX Copia e Cola copiado.');
      window.setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      onNotify('error', 'Não foi possível copiar o código PIX.');
    }
  };

  if (activeOrder) {
    const statusMeta = PAYMENT_STATUS_META[currentPaymentStatus];
    const isTestEnv = activeOrder.mpEnvironment === 'test' || activeOrder.isSandbox;

    return (
      <div className="max-w-4xl mx-auto px-5 md:px-10 py-10 space-y-8">
        <div className="bg-[#0A101D] border border-[#D4AF37]/35 p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] text-[#E8C96A]">
                Pedido {activeOrder.id} · Mercado Pago PIX{' '}
                {isTestEnv ? '(Ambiente de Teste)' : '(Produção)'}
              </p>
              <h1 className="font-display text-3xl md:text-4xl text-[#F8FAFC] mt-1">
                {currentPaymentStatus === 'approved' ? 'Pagamento confirmado' : 'Pague com PIX'}
              </h1>
              <p className="text-xs text-[#94A3B8] mt-1">{activeOrder.raffleTitle}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#94A3B8]">
                {currentPaymentStatus === 'approved' ? 'Status' : 'Expira em'}
              </p>
              {currentPaymentStatus === 'approved' ? (
                <p className="font-mono text-lg text-emerald-300 inline-flex items-center gap-1.5 mt-1">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  Aprovado
                </p>
              ) : (
                <p className="font-mono text-2xl text-[#E8C96A] tabular-nums inline-flex items-center gap-2">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  {countdown}
                </p>
              )}
            </div>
          </div>

          <div className={`border p-4 flex items-start justify-between gap-3 text-xs ${statusMeta.tone}`}>
            <div className="flex items-start gap-3">
              {currentPaymentStatus === 'approved' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              ) : currentPaymentStatus === 'rejected' ||
                currentPaymentStatus === 'cancelled' ||
                currentPaymentStatus === 'refunded' ? (
                <XCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p className="font-semibold">
                  {isException ? 'Pagamento aprovado após expiração (revisão/estorno)' : statusMeta.label}
                </p>
                <p className="leading-relaxed opacity-90">
                  {isException
                    ? liveStatus?.paymentExceptionReason ||
                      activeOrder.paymentExceptionReason ||
                      'Um ou mais números expiraram e foram adquiridos por outro comprador. Nossa equipe fará a revisão e estorno.'
                    : statusMeta.description}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void pollOrderStatus()}
              disabled={checkingStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-current/30 text-[11px] font-medium hover:bg-white/10 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Atualizar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-5 flex flex-col items-center justify-center bg-white p-5">
              {officialQrDataUri ? (
                <img
                  src={officialQrDataUri}
                  alt="QR Code PIX oficial Mercado Pago"
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 bg-neutral-100 border border-neutral-200 flex items-center justify-center p-4 text-center text-xs text-neutral-600">
                  QR Code oficial indisponível para este pedido.
                </div>
              )}
              <p className="text-[11px] font-mono text-neutral-600 mt-3 text-center break-all">
                MP ID: {activeOrder.mpPaymentId || '—'} · REF: {activeOrder.externalTxId}
              </p>
            </div>

            <div className="md:col-span-7 space-y-5">
              <div className="grid grid-cols-2 gap-4 border-b border-white/10 pb-4">
                <div>
                  <p className="text-xs text-[#94A3B8]">Valor exato</p>
                  <p className="font-display text-3xl text-[#E8C96A] tabular-nums">
                    {formatBrlFromCents(activeOrder.totalCents)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#94A3B8]">Números reservados</p>
                  <p className="font-mono text-sm text-[#F8FAFC] tabular-nums mt-1">
                    {activeOrder.numbers.length}{' '}
                    {activeOrder.numbers.length === 1 ? 'cota' : 'cotas'}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs text-[#94A3B8] mb-1.5">Seus números</p>
                <div className="flex flex-wrap gap-2">
                  {activeOrder.numbers.map((n) => (
                    <span
                      key={n}
                      className="px-2.5 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/40 font-mono text-xs text-[#E8C96A] tabular-nums"
                    >
                      {formatTicketNumber(n, cart?.totalNumbers || 200)}
                    </span>
                  ))}
                </div>
              </div>

              {pixCopyCode && (
                <div>
                  <label htmlFor="pix-copia-cola" className="block text-xs text-[#CBD5E1] mb-1.5">
                    PIX Copia e Cola (Mercado Pago)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="pix-copia-cola"
                      type="text"
                      readOnly
                      value={pixCopyCode}
                      className="flex-1 px-3 py-2.5 bg-[#05070B] border border-white/15 font-mono text-[11px] text-[#CBD5E1]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyPix}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] whitespace-nowrap cursor-pointer"
                    >
                      {copiedPix ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedPix ? 'Copiado' : 'Copiar código'}</span>
                    </button>
                  </div>
                </div>
              )}

              <ol className="text-xs text-[#94A3B8] space-y-1 list-decimal list-inside border-t border-white/10 pt-3">
                <li>Abra o app do seu banco e escolha pagar via PIX.</li>
                <li>Escaneie o QR Code acima ou cole o código Copia e Cola.</li>
                <li>Confira o valor exato de {formatBrlFromCents(activeOrder.totalCents)} e confirme.</li>
                <li>O status será atualizado automaticamente após confirmação do Mercado Pago.</li>
              </ol>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="px-6 py-2.5 bg-white/10 border border-white/15 text-xs font-semibold text-[#F8FAFC] hover:border-[#D4AF37] cursor-pointer"
                >
                  Acompanhar em Meus números
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  className="px-5 py-2.5 text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  Voltar às rifas
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!cart) {
    return (
      <div className="max-w-2xl mx-auto px-5 py-20 text-center space-y-5">
        <Ticket className="w-10 h-10 text-[#D4AF37] mx-auto" aria-hidden="true" />
        <h1 className="font-display text-3xl text-[#F8FAFC]">Nenhum número reservado</h1>
        <p className="text-sm text-[#94A3B8]">
          Escolha uma rifa na vitrine e selecione seus números para iniciar o checkout.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-6 py-3 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer"
        >
          Explorar rifas
        </button>
      </div>
    );
  }

  const mpUnavailable = mpConfig !== null && !mpConfig.enabled;

  return (
    <div className="max-w-5xl mx-auto px-5 md:px-10 py-10 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E8C96A] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Voltar à rifa</span>
      </button>

      {mpUnavailable && (
        <div
          role="status"
          className="bg-amber-500/10 border border-amber-400/40 p-4 flex items-start gap-3 text-xs text-amber-100"
        >
          <AlertTriangle className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">PIX Mercado Pago ainda não habilitado neste ambiente</p>
            <p className="leading-relaxed opacity-90">
              Para segurança financeira, não geramos QR Codes fictícios. A geração de cobrança será liberada
              assim que as credenciais oficiais do Mercado Pago (<code>MP_ACCESS_TOKEN</code>) forem
              configuradas no servidor.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-[#0A101D] border border-white/10 p-6 md:p-8 space-y-5"
        >
          <div className="border-b border-white/10 pb-4">
            <h1 className="font-display text-3xl text-[#F8FAFC]">Seus dados para participação</h1>
            <p className="text-xs text-[#94A3B8] mt-1">
              O valor total é validado exclusivamente no servidor antes de criar a cobrança PIX no Mercado Pago.
            </p>
          </div>

          {formError && (
            <div role="alert" className="p-3 bg-rose-500/10 border border-rose-400/40 text-xs text-rose-200">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="buyer-name" className="block text-xs text-[#CBD5E1] mb-1.5">
                Nome completo
              </label>
              <input
                id="buyer-name"
                type="text"
                required
                minLength={3}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Mariana Souza"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label htmlFor="buyer-cpf" className="block text-xs text-[#CBD5E1] mb-1.5">
                CPF
              </label>
              <input
                id="buyer-cpf"
                type="text"
                required
                inputMode="numeric"
                value={cpf}
                onChange={(e) => setCpf(formatCpf(e.target.value))}
                placeholder="000.000.000-00"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm font-mono text-[#F8FAFC] tabular-nums focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div>
              <label htmlFor="buyer-phone" className="block text-xs text-[#CBD5E1] mb-1.5">
                WhatsApp / Telefone
              </label>
              <input
                id="buyer-phone"
                type="tel"
                required
                minLength={8}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(11) 99999-0000"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="buyer-email" className="block text-xs text-[#CBD5E1] mb-1.5">
                E-mail
              </label>
              <input
                id="buyer-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 text-xs text-[#CBD5E1] pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 accent-[#D4AF37]"
            />
            <span className="leading-relaxed">
              Li e aceito os termos de uso, o regulamento desta rifa e a emissão da cobrança PIX via Mercado Pago.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting || mpUnavailable}
            className="w-full py-3.5 bg-[#D4AF37] text-[#05070B] text-sm font-semibold tracking-[0.04em] hover:bg-[#E8C96A] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {mpUnavailable
              ? 'PIX MERCADO PAGO NÃO HABILITADO'
              : submitting
                ? 'Gerando cobrança PIX...'
                : 'GERAR PIX MERCADO PAGO'}
          </button>
        </form>

        <aside className="lg:col-span-5 bg-[#0A101D] border border-white/10 p-6 space-y-5">
          <div className="flex items-center justify-between text-xs text-[#E8C96A]">
            <span className="uppercase tracking-[0.16em]">Resumo da reserva</span>
            <span className="font-mono tabular-nums inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              {countdown}
            </span>
          </div>

          <div>
            <h2 className="font-display text-2xl text-[#F8FAFC]">{cart.raffleTitle}</h2>
            <p className="text-xs text-[#94A3B8] mt-1 tabular-nums">
              {cart.numbers.length} × {formatBrlFromCents(cart.unitPriceCents)}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {cart.numbers.map((n) => (
              <span
                key={n}
                className="px-2.5 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/35 font-mono text-xs text-[#E8C96A] tabular-nums"
              >
                {formatTicketNumber(n, cart.totalNumbers)}
              </span>
            ))}
          </div>

          <div className="border-t border-white/10 pt-4 flex items-baseline justify-between">
            <span className="text-xs text-[#94A3B8]">Total a pagar</span>
            <span className="font-display text-3xl text-[#E8C96A] tabular-nums">
              {formatBrlFromCents(cart.totalCents)}
            </span>
          </div>

          <p className="text-[11px] text-[#94A3B8] border-t border-white/10 pt-3">
            Pagamento processado exclusivamente via API oficial do <strong>Mercado Pago</strong>.
            {mpConfig?.environment === 'test' && ' (Ambiente atual: Teste)'}
          </p>
        </aside>
      </div>
    </div>
  );
}
