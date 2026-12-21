import { Component, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error) {
    console.error('MAJESTIC UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#05070B] text-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0A101D] border border-white/10 p-8">
            <h1 className="font-display text-3xl text-[#E8C96A] mb-3">
              Não foi possível carregar esta visão
            </h1>
            <p className="text-sm text-[#94A3B8] mb-6">
              Ocorreu uma falha inesperada na interface. Nenhuma informação foi alterada no servidor.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.assign('/');
              }}
              className="px-5 py-2.5 bg-[#D4AF37] text-[#05070B] text-sm font-semibold hover:bg-[#E8C96A] transition-colors cursor-pointer"
            >
              Voltar ao início
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
