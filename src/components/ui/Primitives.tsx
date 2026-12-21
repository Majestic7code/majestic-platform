import { useState, type ReactNode } from 'react';
import { X, CheckCircle2, AlertTriangle, Clock, ShieldCheck, Ban } from 'lucide-react';

export function MajesticMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12 45L17 21L32 34L47 21L52 45H12Z"
        stroke="#D4AF37"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="17" r="2.8" fill="#D4AF37" />
      <line x1="12" y1="50" x2="52" y2="50" stroke="#D4AF37" strokeWidth="2.4" />
    </svg>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#0A101D] to-[#05070B] border border-white/10 text-center p-6 ${className}`}
        role="img"
        aria-label={alt}
      >
        <MajesticMark className="w-9 h-9 mb-3 opacity-80" />
        <span className="text-xs text-[#94A3B8] max-w-[200px]">{fallbackTitle || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function InlineStatus({
  tone,
  label,
}: {
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  label: string;
}) {
  if (tone === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E8C96A]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (tone === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (tone === 'danger') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-300">
        <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto bg-[#0A101D] border border-[#D4AF37]/25`}>
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10 sticky top-0 bg-[#0A101D] z-10">
          <h2 className="font-display text-2xl font-semibold text-[#F8FAFC]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-2 text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function ToastNotice({
  notice,
  onDismiss,
}: {
  notice: { type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!notice) return null;
  const isError = notice.type === 'error';
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-[60] max-w-md flex items-start gap-3 px-4 py-3 border ${
        isError
          ? 'bg-[#1A0D12] border-rose-400/40 text-rose-100'
          : 'bg-[#0F172A] border-[#D4AF37]/45 text-[#F8FAFC]'
      }`}
    >
      {isError ? (
        <AlertTriangle className="w-4 h-4 text-rose-300 mt-0.5 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
      )}
      <p className="text-sm leading-snug">{notice.message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar aviso"
        className="text-[#94A3B8] hover:text-white ml-2 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-4" aria-label="Carregando dados">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 w-full bg-white/5 animate-pulse" />
      ))}
    </div>
  );
}
