export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  isActive: boolean;
  expiresAt: string | null;
  maxDevices: number;
}
