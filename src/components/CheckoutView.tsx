import { useEffect, useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, Check, Clock, Copy, ShieldAlert, Ticket } from 'lucide-react';
import {
  formatBrlFromCents,
  formatCpf,
  formatTicketNumber,
  isValidCpf,
  type RaffleOrder,
} from '../domain/raffles';
import { useAuth } from '../context/AuthContext';
import { getOrCreateHolderKey, type ActiveReservationCart } from '../lib/holderKey';
import { saveRaffleOrderToFirestore } from '../lib/majesticService';

function formatCountdown(expiresIso: string): string {
  const diffMs = new Date(expiresIso).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return '00:00';
  const totalSec = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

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
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedPix, setCopiedPix] = useState(false);

  const activeOrder = pendingOrder;

  useEffect(() => {
    if (profile?.displayName && !name) setName(profile.displayName);
    if ((privateInfo?.email || firebaseUser?.email) && !email) {
      setEmail(privateInfo?.email || firebaseUser?.email || '');
    }
    if (privateInfo?.phone && !phone) setPhone(privateInfo.phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, privateInfo, firebaseUser]);

  const timerTarget = activeOrder?.expiresAt || cart?.reservedUntil || '';
  useEffect(() => {
    if (!timerTarget) return;
    setCountdown(formatCountdown(timerTarget));
    const timer = window.setInterval(() => {
      setCountdown(formatCountdown(timerTarget));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timerTarget]);

  useEffect(() => {
    if (!activeOrder?.pixCode) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeOrder.pixCode, {
      margin: 2,
      width: 240,
      color: { dark: '#05070B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrder?.pixCode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cart) return;
    setFormError(null);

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
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
      const body = (await res.json()) as { order?: RaffleOrder; error?: string };
      if (!res.ok || !body.order) {
        throw new Error(body.error || 'Não foi possível criar o pedido.');
      }
      if (firebaseUser) {
        try {
          await saveRaffleOrderToFirestore(firebaseUser.uid, body.order);
        } catch {
          // Order remains accessible in server session & holderKey history
        }
      }
      onOrderCreated(body.order);
      onNotify('success', 'Pedido gerado em ambiente de testes com QR Code PIX.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao finalizar checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyPix = async () => {
    if (!activeOrder?.pixCode) return;
    try {
      await navigator.clipboard.writeText(activeOrder.pixCode);
      setCopiedPix(true);
      onNotify('success', 'Código PIX Copia e Cola copiado.');
      window.setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      onNotify('error', 'Não foi possível copiar o código PIX.');
    }
  };

  if (activeOrder) {
    return (
      <div className="max-w-4xl mx-auto px-5 md:px-10 py-10 space-y-8">
        <div className="bg-[#0A101D] border border-[#D4AF37]/35 p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] text-[#E8C96A]">
                Pedido {activeOrder.id} · Ambiente de testes
              </p>
              <h1 className="font-display text-3xl md:text-4xl text-[#F8FAFC] mt-1">
                Finalize com PIX
              </h1>
              <p className="text-xs text-[#94A3B8] mt-1">{activeOrder.raffleTitle}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#94A3B8]">Reserva válida por</p>
              <p className="font-mono text-2xl text-[#E8C96A] tabular-nums inline-flex items-center gap-2">
                <Clock className="w-4 h-4" aria-hidden="true" />
                {countdown}
              </p>
            </div>
          </div>

          <div className="bg-amber-500/10 border border-amber-400/35 p-4 flex items-start gap-3 text-xs text-amber-100">
            <ShieldAlert className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Ambiente de testes (Sandbox):</strong> este QR Code EMV demonstra o fluxo técnico
              de checkout. Nenhuma cobrança financeira real é realizada e o pagamento permanece em
              aguardando confirmação até aprovação jurídica e do provedor PIX.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-5 flex flex-col items-center justify-center bg-white p-5">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Code PIX do pedido"
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 bg-neutral-200 animate-pulse" />
              )}
              <p className="text-[11px] font-mono text-neutral-600 mt-3">
                TXID: {activeOrder.externalTxId}
              </p>
            </div>

            <div className="md:col-span-7 space-y-5">
              <div className="grid grid-cols-2 gap-4 border-b border-white/10 pb-4">
                <div>
                  <p className="text-xs text-[#94A3B8]">Valor total</p>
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

              <div>
                <label htmlFor="pix-copia-cola" className="block text-xs text-[#CBD5E1] mb-1.5">
                  PIX Copia e Cola (EMV BR Code)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="pix-copia-cola"
                    type="text"
                    readOnly
                    value={activeOrder.pixCode}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-[#0A101D] border border-white/10 p-6 md:p-8 space-y-5"
        >
          <div className="border-b border-white/10 pb-4">
            <h1 className="font-display text-3xl text-[#F8FAFC]">Seus dados para participação</h1>
            <p className="text-xs text-[#94A3B8] mt-1">
              O total é recalculado no servidor com validação de CPF e prevenção contra duplicidade.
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
              Li e aceito os termos de uso, o regulamento desta rifa e estou ciente de que este checkout
              opera em ambiente de testes sem cobrança real até habilitação legal.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 bg-[#D4AF37] text-[#05070B] text-sm font-semibold tracking-[0.04em] hover:bg-[#E8C96A] transition-colors cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Gerando pedido...' : 'GERAR QR CODE PIX (TESTE)'}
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
        </aside>
      </div>
    </div>
  );
}
