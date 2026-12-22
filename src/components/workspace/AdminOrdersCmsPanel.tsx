import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, Eye, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { formatBrlFromCents, formatTicketNumber, type RaffleOrder } from '../../domain/raffles';
import {
  fetchAllRaffleOrdersForStaff,
  formatFirestoreDate,
  type PersistedRaffleOrderRecord,
} from '../../lib/majesticService';
import { InlineStatus, Modal, SkeletonRows } from '../ui/Primitives';

const STATUS_LABELS: Record<RaffleOrder['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  awaiting_payment: { label: 'Aguardando PIX', tone: 'warning' },
  paid: { label: 'Pago (MP verificado)', tone: 'success' },
  expired: { label: 'Expirado', tone: 'neutral' },
  cancelled: { label: 'Cancelado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'danger' },
  rejected: { label: 'Recusado (MP)', tone: 'danger' },
  needs_refund_or_review: { label: 'Revisão / Estorno', tone: 'danger' },
};

export function AdminOrdersCmsPanel({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', msg: string) => void;
}) {
  const [orders, setOrders] = useState<PersistedRaffleOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RaffleOrder['status']>('all');
  const [selected, setSelected] = useState<PersistedRaffleOrderRecord | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchAllRaffleOrdersForStaff();
      setOrders(rows);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Erro ao consultar pedidos no Firestore.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.buyerName.toLowerCase().includes(q) ||
        o.buyerEmail.toLowerCase().includes(q) ||
        o.raffleTitle.toLowerCase().includes(q) ||
        o.externalTxId.toLowerCase().includes(q)
      );
    });
  }, [orders, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-amber-500/10 border border-amber-400/35 p-4 flex items-start gap-3 text-xs text-amber-100">
        <ShieldAlert className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Integridade financeira Mercado Pago:</strong> pedidos só mudam para <em>Pago</em> após
          validação de assinatura <code>x-signature</code> e consulta direta à API oficial do Mercado Pago
          (<code>GET /v1/payments/{'{id}'}</code>). Não há aprovação manual falsa de pagamentos.
        </p>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pedido, cliente, rifa ou TXID..."
              aria-label="Buscar pedido"
              className="pl-9 pr-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC] w-72 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | RaffleOrder['status'])}
            aria-label="Filtrar status do pedido"
            className="px-3 py-2 bg-[#05070B] border border-white/15 text-xs text-[#F8FAFC]"
          >
            <option value="all">Todos os status</option>
            {(Object.keys(STATUS_LABELS) as RaffleOrder['status'][]).map((st) => (
              <option key={st} value={st}>
                {STATUS_LABELS[st].label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={loadOrders}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:border-[#D4AF37] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Atualizar pedidos</span>
        </button>
      </div>

      {loading ? (
        <SkeletonRows rows={5} />
      ) : filtered.length === 0 ? (
        <div className="bg-[#0A101D] border border-white/10 p-10 text-center text-xs text-[#94A3B8]">
          Nenhum pedido encontrado no Firestore.
        </div>
      ) : (
        <div className="overflow-x-auto border border-white/10 bg-[#0A101D]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#05070B] border-b border-white/10 text-[#94A3B8] uppercase tracking-[0.12em] text-[11px]">
              <tr>
                <th className="py-3 px-4">Pedido</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Rifa</th>
                <th className="py-3 px-4">Cotas</th>
                <th className="py-3 px-4">Valor</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtered.map((ord) => {
                const st = STATUS_LABELS[ord.status] || { label: ord.status, tone: 'neutral' as const };
                return (
                  <tr key={ord.id} className="hover:bg-white/[0.02]">
                    <td className="py-3.5 px-4 font-mono text-[#E8C96A] whitespace-nowrap">
                      <p>{ord.id}</p>
                      <p className="text-[10px] text-[#64748B]">{formatFirestoreDate(ord.createdAt)}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="text-[#F8FAFC]">{ord.buyerName}</p>
                      <p className="text-[11px] text-[#94A3B8] font-mono">
                        {ord.buyerCpfMasked || '***.***.***-**'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-[#CBD5E1] max-w-[200px] truncate">{ord.raffleTitle}</td>
                    <td className="py-3.5 px-4 font-mono text-[#F8FAFC] tabular-nums">
                      {ord.numbers.length}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#E8C96A] tabular-nums whitespace-nowrap">
                      {formatBrlFromCents(ord.totalCents)}
                    </td>
                    <td className="py-3.5 px-4">
                      <InlineStatus tone={st.tone} label={st.label} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(ord)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-white/15 text-[11px] text-[#F8FAFC] hover:border-[#D4AF37] cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Abrir</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(selected)}
        title={selected ? `Pedido ${selected.id}` : 'Detalhes do pedido'}
        onClose={() => setSelected(null)}
        maxWidth="max-w-2xl"
      >
        {selected && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-white/10 pb-4">
              <div>
                <p className="text-[#94A3B8]">Cliente</p>
                <p className="text-sm text-[#F8FAFC] font-medium">{selected.buyerName}</p>
                <p className="text-[#CBD5E1]">{selected.buyerEmail}</p>
                {selected.buyerPhone && <p className="text-[#94A3B8]">{selected.buyerPhone}</p>}
              </div>
              <div>
                <p className="text-[#94A3B8]">CPF (mascarado)</p>
                <p className="font-mono text-[#F8FAFC]">{selected.buyerCpfMasked || '***.***.***-**'}</p>
                <p className="text-[#94A3B8] mt-2">Referência / MP Payment ID</p>
                <p className="font-mono text-[#E8C96A] break-all">
                  {selected.mpPaymentId ? `MP ${selected.mpPaymentId}` : '—'} · {selected.externalTxId}
                </p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Rifa</p>
                <p className="text-[#F8FAFC]">{selected.raffleTitle}</p>
              </div>
              <div>
                <p className="text-[#94A3B8]">Valor total</p>
                <p className="font-display text-2xl text-[#E8C96A] tabular-nums">
                  {formatBrlFromCents(selected.totalCents)}
                </p>
              </div>
            </div>

            <div>
              <p className="text-[#94A3B8] mb-2">Números reservados ({selected.numbers.length})</p>
              <div className="flex flex-wrap gap-2">
                {selected.numbers.map((n) => (
                  <span
                    key={n}
                    className="px-2 py-1 bg-[#D4AF37]/15 border border-[#D4AF37]/35 font-mono text-[#E8C96A] tabular-nums"
                  >
                    {formatTicketNumber(n, 200)}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <p className="font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37]" aria-hidden="true" />
                <span>Linha do tempo de eventos</span>
              </p>
              {selected.events && selected.events.length > 0 ? (
                <div className="space-y-2">
                  {selected.events.map((ev, idx) => (
                    <div key={idx} className="p-3 bg-[#05070B] border border-white/10 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#E8C96A]">{ev.type}</span>
                        <span className="font-mono text-[10px] text-[#94A3B8]">
                          {formatFirestoreDate(ev.createdAt)}
                        </span>
                      </div>
                      <p className="text-[#CBD5E1]">{ev.summary}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[#94A3B8]">
                  Pedido registrado em {formatFirestoreDate(selected.createdAt)} ({selected.status}).
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
