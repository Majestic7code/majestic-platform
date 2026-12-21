import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Modal } from './ui/Primitives';
import { useAuth } from '../context/AuthContext';
import {
  auth,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from '../lib/firebase';
import { ensureUserAccountRecords } from '../lib/majesticService';

export function AuthModal({
  open,
  onClose,
  onSuccess,
  pendingReferralCode,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  pendingReferralCode?: string | null;
}) {
  const { signInGoogle } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const formatFirebaseAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('operation-not-allowed')) {
      return 'Login por e-mail e senha ainda não está habilitado no Firebase Console. Utilize o botão "Continuar com Google" ou ative o provedor Email/Password no painel do Firebase.';
    }
    if (raw.includes('invalid-credential') || raw.includes('wrong-password')) {
      return 'Credenciais inválidas. Verifique seu e-mail e senha.';
    }
    if (raw.includes('email-already-in-use')) {
      return 'Este e-mail já está cadastrado.';
    }
    if (raw.includes('popup-closed-by-user')) {
      return 'Janela de autenticação fechada antes da conclusão.';
    }
    return 'Não foi possível concluir a autenticação. Tente novamente.';
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      await signInGoogle();
      onSuccess();
      onClose();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);

    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email.trim());
        setInfo('Se o e-mail estiver cadastrado, enviamos instruções de recuperação.');
        return;
      }

      if (mode === 'register') {
        if (name.trim().length < 2) {
          setError('Informe seu nome completo.');
          return;
        }
        if (password.length < 8) {
          setError('A senha deve ter pelo menos 8 caracteres.');
          return;
        }
        if (password !== confirmPassword) {
          setError('A confirmação de senha não confere.');
          return;
        }
        if (!acceptedTerms) {
          setError('É necessário aceitar os termos de uso.');
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await ensureUserAccountRecords({
          uid: cred.user.uid,
          email: cred.user.email || email.trim(),
          displayName: name.trim(),
          phone: phone.trim(),
          emailVerified: cred.user.emailVerified,
        });
        onSuccess();
        onClose();
        return;
      }

      await signInWithEmailAndPassword(auth, email.trim(), password);
      onSuccess();
      onClose();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} title="Entrar na MAJESTIC" onClose={onClose} maxWidth="max-w-lg">
      {pendingReferralCode && (
        <div className="mb-5 p-3 bg-[#141E33] border border-[#D4AF37]/30 text-xs text-[#E2E8F0]">
          Código de indicação detectado:{' '}
          <span className="font-mono text-[#E8C96A] font-medium">{pendingReferralCode}</span>
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogle}
        disabled={loading}
        className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-[#F8FAFC] text-[#05070B] text-sm font-semibold hover:bg-[#E2E8F0] transition-colors cursor-pointer disabled:opacity-60"
      >
        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
        <span>Continuar com Google</span>
      </button>

      <div className="my-6 flex items-center gap-4 text-xs text-[#94A3B8]">
        <div className="h-px flex-1 bg-white/10" />
        <span>ou continue com seu e-mail</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      <div className="flex border-b border-white/10 mb-5 gap-6 text-sm">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
            setInfo('');
          }}
          className={`pb-2.5 whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
            mode === 'login' ? 'border-[#D4AF37] text-[#F8FAFC]' : 'border-transparent text-[#94A3B8]'
          }`}
        >
          Entrar
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError('');
            setInfo('');
          }}
          className={`pb-2.5 whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
            mode === 'register' ? 'border-[#D4AF37] text-[#F8FAFC]' : 'border-transparent text-[#94A3B8]'
          }`}
        >
          Criar conta
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('reset');
            setError('');
            setInfo('');
          }}
          className={`pb-2.5 whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
            mode === 'reset' ? 'border-[#D4AF37] text-[#F8FAFC]' : 'border-transparent text-[#94A3B8]'
          }`}
        >
          Recuperar senha
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === 'register' && (
          <>
            <div>
              <label htmlFor="auth-name" className="block text-xs text-[#CBD5E1] mb-1.5">
                Nome completo
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome completo"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label htmlFor="auth-phone" className="block text-xs text-[#CBD5E1] mb-1.5">
                Telefone (opcional)
              </label>
              <input
                id="auth-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+55 (11) 99999-9999"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs text-[#CBD5E1] mb-1.5">
            E-mail
          </label>
          <input
            id="auth-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
            className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        {mode !== 'reset' && (
          <div>
            <label htmlFor="auth-password" className="block text-xs text-[#CBD5E1] mb-1.5">
              Senha
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'register' ? 8 : 6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 8 caracteres"
              className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        )}

        {mode === 'register' && (
          <>
            <div>
              <label htmlFor="auth-confirm" className="block text-xs text-[#CBD5E1] mb-1.5">
                Confirmar senha
              </label>
              <input
                id="auth-confirm"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a senha"
                className="w-full px-3.5 py-2.5 bg-[#05070B] border border-white/15 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <label className="flex items-start gap-2.5 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 accent-[#D4AF37]"
              />
              <span>
                Aceito os termos de uso, política de privacidade e o regulamento das rifas.
              </span>
            </label>
          </>
        )}

        {error && (
          <p className="text-xs text-rose-300 bg-rose-950/30 border border-rose-400/30 px-3 py-2">
            {error}
          </p>
        )}
        {info && (
          <p className="text-xs text-[#E8C96A] bg-[#141E33] border border-[#D4AF37]/30 px-3 py-2">
            {info}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 bg-[#D4AF37] text-[#05070B] text-sm font-semibold hover:bg-[#E8C96A] transition-colors cursor-pointer disabled:opacity-60"
        >
          {loading
            ? 'Processando...'
            : mode === 'login'
              ? 'Entrar com e-mail'
              : mode === 'register'
                ? 'Concluir cadastro'
                : 'Enviar link de recuperação'}
        </button>
      </form>
    </Modal>
  );
}
