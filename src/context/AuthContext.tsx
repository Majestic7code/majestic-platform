import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  signInWithGoogle,
  signOutCurrentUser,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  ensureUserAccountRecords,
  fetchBrandingSettings,
  type ModeratorPermissionRecord,
  type UserPrivateRecord,
  type UserProfileRecord,
} from '../lib/majesticService';
import { DEFAULT_BRANDING, type BrandingConfig } from '../lib/seedData';
import type { ModeratorPermission, UserRole } from '../domain/permissions';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfileRecord | null;
  privateInfo: UserPrivateRecord | null;
  role: UserRole;
  moderatorRecord: ModeratorPermissionRecord | null;
  permissions: ModeratorPermission[];
  branding: BrandingConfig;
  signInGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshBranding: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateRecord | null>(null);
  const [role, setRole] = useState<UserRole>('user');
  const [moderatorRecord, setModeratorRecord] = useState<ModeratorPermissionRecord | null>(null);
  const [branding, setBranding] = useState<BrandingConfig>(DEFAULT_BRANDING);

  const refreshBranding = useCallback(async () => {
    const next = await fetchBrandingSettings();
    setBranding(next);
  }, []);

  const syncUser = useCallback(async (user: User | null) => {
    if (!user) {
      setProfile(null);
      setPrivateInfo(null);
      setRole('user');
      setModeratorRecord(null);
      return;
    }
    try {
      const account = await ensureUserAccountRecords({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Participante',
        photoUrl: user.photoURL || '',
        emailVerified: Boolean(user.emailVerified),
      });
      setProfile(account.profile);
      setPrivateInfo(account.privateInfo);
      setRole(account.role);
      setModeratorRecord(account.moderatorRecord);
    } catch (error) {
      console.error('Erro ao sincronizar conta:', error);
    }
  }, []);

  useEffect(() => {
    testFirestoreConnection();
    refreshBranding();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await syncUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, [syncUser, refreshBranding]);

  const signInGoogle = useCallback(async () => {
    const result = await signInWithGoogle();
    await syncUser(result.user);
  }, [syncUser]);

  const signOut = useCallback(async () => {
    await signOutCurrentUser();
    setProfile(null);
    setPrivateInfo(null);
    setRole('user');
    setModeratorRecord(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await syncUser(firebaseUser);
    }
  }, [firebaseUser, syncUser]);

  const permissions: ModeratorPermission[] =
    role === 'moderator' && moderatorRecord?.active ? moderatorRecord.permissions : [];

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        privateInfo,
        role,
        moderatorRecord,
        permissions,
        branding,
        signInGoogle,
        signOut,
        refreshProfile,
        refreshBranding,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  return ctx;
}
