import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from './firebase';
import { validateImageFileMeta } from '../domain/raffles';

function sanitizeFileName(name: string): string {
  const clean = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-');
  return clean.slice(-80) || 'imagem.jpg';
}

export function isFirebaseStorageUrl(url: string): boolean {
  return url.includes('firebasestorage.googleapis.com') || url.includes('firebasestorage.app');
}

export function formatStorageError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('storage/object-not-found') || msg.includes('404') || msg.includes('Not Found')) {
    return 'O bucket do Firebase Storage ainda não está ativado no Firebase Console deste projeto. Ative o Firebase Storage (e publique storage.rules) ou informe temporariamente uma URL HTTPS válida.';
  }
  if (msg.includes('storage/unauthorized')) {
    return 'Permissão negada no Firebase Storage. Verifique se você está autenticado como superadmin (majestic7code@gmail.com) e se o arquivo storage.rules foi publicado no Console.';
  }
  if (msg.includes('storage/canceled')) {
    return 'Upload cancelado.';
  }
  if (msg.includes('storage/retry-limit-exceeded')) {
    return 'Falha de rede durante o upload. Verifique sua conexão e tente novamente.';
  }
  return `Falha no upload para o Firebase Storage: ${msg}`;
}

export async function uploadRaffleImage(params: {
  raffleId: string;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<{ url: string; storagePath: string }> {
  const validation = validateImageFileMeta({ type: params.file.type, size: params.file.size });
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const safeRaffleId = params.raffleId.replace(/[^a-zA-Z0-9_-]/g, '') || 'nova-rifa';
  const fileName = `${Date.now()}_${sanitizeFileName(params.file.name)}`;
  const storagePath = `raffles/${safeRaffleId}/${fileName}`;
  const fileRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, params.file, {
      contentType: params.file.type,
      cacheControl: 'public, max-age=31536000',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && params.onProgress) {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          params.onProgress(pct);
        }
      },
      (error) => {
        reject(new Error(formatStorageError(error)));
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({ url, storagePath });
        } catch (err) {
          reject(new Error(formatStorageError(err)));
        }
      },
    );
  });
}

export async function deleteRaffleImageByUrl(url: string): Promise<void> {
  if (!isFirebaseStorageUrl(url)) return;
  const fileRef = ref(storage, url);
  await deleteObject(fileRef);
}
