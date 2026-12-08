import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { UserProfile } from '../models';

const AVATAR_SIZE = 256;

/**
 * Profils utilisateurs Firestore (collection `users`).
 * Règles : lecture si connecté, écriture uniquement sur son propre profil.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private readonly usersSubject = new BehaviorSubject<UserProfile[]>([]);
  readonly users$: Observable<UserProfile[]> = this.usersSubject.asObservable();

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private usersUnsubscribe: (() => void) | null = null;

  async createProfile(
    uid: string,
    profile: Pick<UserProfile, 'pseudo' | 'email' | 'avatar'>,
  ): Promise<void> {
    await setDoc(doc(getFirebaseDb(), 'users', uid), {
      pseudo: profile.pseudo,
      email: profile.email,
      avatar: profile.avatar || '',
      createdAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
    });
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    const snap = await getDoc(doc(getFirebaseDb(), 'users', uid));
    if (!snap.exists()) return null;
    return { uid: snap.id, ...(snap.data() as UserProfile) };
  }

  async updateAvatar(uid: string, avatarDataUrl: string): Promise<void> {
    await updateDoc(doc(getFirebaseDb(), 'users', uid), { avatar: avatarDataUrl });
  }

  /** Met à jour `lastSeen` (présence « en ligne »). */
  async touchLastSeen(uid: string): Promise<void> {
    try {
      await updateDoc(doc(getFirebaseDb(), 'users', uid), { lastSeen: serverTimestamp() });
    } catch {
      // Profil pas encore créé : on ignore, il sera créé à l'inscription.
    }
  }

  /** Battements de présence toutes les 30 s, navigateur uniquement. */
  startHeartbeat(uid: string): void {
    if (!this.isBrowser) return;
    this.stopHeartbeat();
    void this.touchLastSeen(uid);
    this.heartbeatTimer = setInterval(() => void this.touchLastSeen(uid), 30_000);
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /** Écoute en direct la liste des membres (navigateur uniquement). */
  watchUsers(): void {
    if (!this.isBrowser || this.usersUnsubscribe) return;
    this.usersUnsubscribe = onSnapshot(collection(getFirebaseDb(), 'users'), (snap) => {
      const users = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as UserProfile) }));
      users.sort((a, b) => (a.pseudo || '').localeCompare(b.pseudo || ''));
      this.usersSubject.next(users);
    });
  }

  stopWatchingUsers(): void {
    this.usersUnsubscribe?.();
    this.usersUnsubscribe = null;
  }

  /**
   * Compresse une photo en avatar JPEG 256 px max (data URL).
   * Navigateur uniquement : utilise Image + canvas.
   */
  compressAvatar(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, AVATAR_SIZE / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Impossible de lire cette image."));
      };
      img.src = url;
    });
  }
}
