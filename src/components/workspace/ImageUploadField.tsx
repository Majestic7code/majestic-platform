import { useRef, useState } from 'react';
import { Upload, Trash2, ImagePlus, AlertTriangle } from 'lucide-react';
import {
  deleteRaffleImageByUrl,
  isFirebaseStorageUrl,
  uploadRaffleImage,
} from '../../lib/storageService';
import { sanitizeSafeUrl } from '../../domain/security';
import { SafeImage } from '../ui/Primitives';

export function ImageUploadField({
  raffleId,
  coverUrl,
  galleryUrls,
  onChangeCover,
  onChangeGallery,
  onNotify,
  disabled = false,
}: {
  raffleId: string;
  coverUrl: string;
  galleryUrls: string[];
  onChangeCover: (url: string) => void;
  onChangeGallery: (urls: string[]) => void;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  disabled?: boolean;
}) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [coverProgress, setCoverProgress] = useState<number | null>(null);
  const [galleryProgress, setGalleryProgress] = useState<number | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  const handleUploadCover = async (file: File | undefined) => {
    if (!file) return;
    setStorageWarning(null);
    setCoverProgress(0);
    try {
      const uploaded = await uploadRaffleImage({
        raffleId,
        file,
        onProgress: setCoverProgress,
      });
      onChangeCover(uploaded.url);
      if (!galleryUrls.includes(uploaded.url)) {
        onChangeGallery([uploaded.url, ...galleryUrls]);
      }
      onNotify('success', 'Imagem de capa enviada para o Firebase Storage.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao enviar capa.';
      setStorageWarning(message);
      onNotify('error', message);
    } finally {
      setCoverProgress(null);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleUploadGallery = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setStorageWarning(null);
    const list = Array.from(files);
    const remaining = Math.max(0, 12 - galleryUrls.length);
    if (remaining === 0) {
      onNotify('error', 'Limite máximo de 12 imagens na galeria.');
      return;
    }
    const batch = list.slice(0, remaining);
    const nextUrls = [...galleryUrls];
    let uploadedCount = 0;

    for (let i = 0; i < batch.length; i += 1) {
      setGalleryProgress(Math.round(((i + 0.1) / batch.length) * 100));
      try {
        const uploaded = await uploadRaffleImage({
          raffleId,
          file: batch[i],
          onProgress: (p) => {
            setGalleryProgress(Math.round(((i + p / 100) / batch.length) * 100));
          },
        });
        nextUrls.push(uploaded.url);
        uploadedCount += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro no upload da galeria.';
        setStorageWarning(message);
        onNotify('error', message);
        break;
      }
    }

    setGalleryProgress(null);
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (uploadedCount > 0) {
      onChangeGallery(nextUrls);
      if (!coverUrl && nextUrls[0]) onChangeCover(nextUrls[0]);
      onNotify('success', `${uploadedCount} imagem(ns) adicionada(s) à galeria.`);
    }
  };

  const handleRemoveImage = async (targetUrl: string) => {
    const nextGallery = galleryUrls.filter((u) => u !== targetUrl);
    onChangeGallery(nextGallery);
    if (coverUrl === targetUrl) {
      onChangeCover(nextGallery[0] || '');
    }
    if (isFirebaseStorageUrl(targetUrl)) {
      try {
        await deleteRaffleImageByUrl(targetUrl);
        onNotify('success', 'Imagem removida do Firebase Storage.');
      } catch {
        onNotify('success', 'Imagem removida da galeria da rifa.');
      }
    }
  };

  const handleAddManualUrl = () => {
    const trimmed = manualUrl.trim();
    if (!trimmed) return;
    const safe = sanitizeSafeUrl(trimmed);
    if (!safe) {
      onNotify('error', 'Informe uma URL segura começando com https:// ou /');
      return;
    }
    if (!coverUrl) onChangeCover(safe);
    if (!galleryUrls.includes(safe)) {
      onChangeGallery([...galleryUrls, safe]);
    }
    setManualUrl('');
  };

  return (
    <div className="space-y-4 border border-white/10 bg-[#05070B] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-[#F8FAFC]">Imagens da rifa (Firebase Storage)</p>
          <p className="text-[11px] text-[#94A3B8]">
            JPG, PNG ou WebP até 5 MB. Pré-visualização, troca e remoção direta.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleUploadCover(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={disabled || coverProgress !== null}
            onClick={() => coverInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] text-[#05070B] text-xs font-semibold hover:bg-[#E8C96A] cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{coverProgress !== null ? `Enviando capa ${coverProgress}%` : 'Enviar capa'}</span>
          </button>

          <input
            ref={galleryInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleUploadGallery(e.target.files)}
          />
          <button
            type="button"
            disabled={disabled || galleryProgress !== null}
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D4AF37]/40 text-xs text-[#E8C96A] hover:bg-[#D4AF37]/10 cursor-pointer disabled:opacity-50"
          >
            <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {galleryProgress !== null ? `Galeria ${galleryProgress}%` : 'Adicionar à galeria'}
            </span>
          </button>
        </div>
      </div>

      {(coverProgress !== null || galleryProgress !== null) && (
        <div className="w-full h-1.5 bg-white/10 overflow-hidden">
          <div
            className="h-full bg-[#D4AF37] transition-all"
            style={{ width: `${coverProgress ?? galleryProgress ?? 0}%` }}
          />
        </div>
      )}

      {storageWarning && (
        <div className="flex items-start gap-2 p-3 bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{storageWarning}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        <div className="md:col-span-4 space-y-1.5">
          <p className="text-[11px] text-[#94A3B8]">Capa principal</p>
          <div className="aspect-[4/3] w-full bg-[#0A101D] border border-white/10 overflow-hidden">
            <SafeImage
              src={coverUrl}
              alt="Pré-visualização da capa"
              className="w-full h-full object-cover"
              fallbackTitle="Sem capa selecionada"
            />
          </div>
        </div>

        <div className="md:col-span-8 space-y-2">
          <p className="text-[11px] text-[#94A3B8]">
            Galeria ({galleryUrls.length} / 12) — clique em "Usar como capa" ou remova imagens não utilizadas
          </p>
          {galleryUrls.length === 0 ? (
            <div className="border border-dashed border-white/15 p-6 text-center text-xs text-[#64748B]">
              Nenhuma imagem adicionada ainda.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {galleryUrls.map((url, idx) => {
                const isCover = url === coverUrl;
                return (
                  <div
                    key={`${url}-${idx}`}
                    className={`border ${isCover ? 'border-[#D4AF37]' : 'border-white/10'} bg-[#0A101D] overflow-hidden flex flex-col`}
                  >
                    <div className="aspect-[4/3] overflow-hidden">
                      <SafeImage src={url} alt={`Imagem ${idx + 1}`} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[10px]">
                      {isCover ? (
                        <span className="text-[#E8C96A] font-semibold">Capa</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onChangeCover(url)}
                          className="text-[#CBD5E1] hover:text-[#E8C96A] cursor-pointer"
                        >
                          Usar como capa
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(url)}
                        aria-label={`Remover imagem ${idx + 1}`}
                        className="text-rose-300 hover:text-rose-200 cursor-pointer p-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
        <input
          type="url"
          value={manualUrl}
          onChange={(e) => setManualUrl(e.target.value)}
          placeholder="Ou cole uma URL HTTPS de imagem (contingência enquanto o bucket é ativado)..."
          className="flex-1 px-3 py-2 bg-[#0A101D] border border-white/15 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#D4AF37]"
        />
        <button
          type="button"
          onClick={handleAddManualUrl}
          className="px-4 py-2 border border-white/15 text-xs text-[#CBD5E1] hover:text-white cursor-pointer whitespace-nowrap"
        >
          Adicionar URL
        </button>
      </div>
    </div>
  );
}
