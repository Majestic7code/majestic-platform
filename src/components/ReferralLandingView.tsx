import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import { lookupReferralCode } from '../lib/majesticService';
import { InlineStatus } from './ui/Primitives';

export function ReferralLandingView({
  code,
  onBackHome,
  onOpenAuth,
}: {
  code: string;
  onBackHome: () => void;
  onOpenAuth: () => void;
}) {
  const [ownerLabel, setOwnerLabel] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'valid' | 'not_found'>('loading');

  useEffect(() => {
    let active = true;
    lookupReferralCode(code).then((info) => {
      if (!active) return;
      if (info && info.active) {
        setOwnerLabel(info.ownerLabel);
        setStatus('valid');
      } else {
        setStatus('not_found');
      }
    });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <main className="max-w-3xl mx-auto px-6 py-20">
      <button
        type="button"
        onClick={onBackHome}
        className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E8C96A] mb-10 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Voltar para a vitrine</span>
      </button>

      <div className="bg-[#0A101D] border border-[#D4AF37]/25 p-8 md:p-12">
        <p className="text-xs font-mono text-[#E8C96A] mb-3 tracking-wider">/indicar/{code.toUpperCase()}</p>
        <h1 className="font-display text-4xl md:text-5xl text-[#F8FAFC] leading-tight mb-4">
          Você foi convidado para a MAJESTIC
        </h1>
        <div className="mb-6">
          {status === 'loading' && <InlineStatus tone="neutral" label="Validando código..." />}
          {status === 'valid' && (
            <InlineStatus tone="success" label={`Código ativo atribuído a ${ownerLabel}`} />
          )}
          {status === 'not_found' && (
            <InlineStatus
              tone="warning"
              label="Código pronto para atribuição após confirmação do participante"
            />
          )}
        </div>

        <p className="text-sm text-[#CBD5E1] leading-relaxed mb-8">
          Crie sua conta ou entre para explorar as rifas disponíveis e vincular este código de indicação.
          As regras de recompensa são definidas por rifa, com bloqueio contra autoindicação e duplicidade.
        </p>

        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#D4AF37] text-[#05070B] text-sm font-semibold hover:bg-[#E8C96A] transition-colors cursor-pointer"
          >
            <span>Criar conta ou entrar</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8]">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
            <span>Protegido contra duplicidade e autoindicação</span>
          </span>
        </div>
      </div>
    </main>
  );
}
