import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { Channel, ChatMessage } from '../models';
import { AuthService } from './auth.service';
import { UserService } from './user.service';

/** Salons cinéma de TalkBox. */
export const CHANNELS: Channel[] = [
  { id: 'general', label: 'Général Cinéma', description: 'On parle de tout, cinéma en général' },
  { id: 'films', label: 'Films', description: 'Films, réalisateurs, classiques et nouveautés' },
  { id: 'series', label: 'Séries', description: 'Séries, saisons et binge-watching' },
  { id: 'actus', label: 'Sorties & Actus', description: 'Sorties, bandes-annonces et actualités' },
  { id: 'coups-de-coeur', label: 'Coups de cœur', description: 'Vos pépites et recommandations' },
];

export const DEFAULT_CHANNEL = 'general';

/**
 * Messages Firestore (collection `messages`), en direct via onSnapshot.
 * Règles : lecture si connecté, création uniquement avec son propre
 * authorId, aucune modification ni suppression.
 */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);

  private readonly messagesSubject = new BehaviorSubject<ChatMessage[]>([]);
  readonly messages$: Observable<ChatMessage[]> = this.messagesSubject.asObservable();

  private readonly channelSubject = new BehaviorSubject<string>(DEFAULT_CHANNEL);
  readonly channel$: Observable<string> = this.channelSubject.asObservable();

  private messagesUnsubscribe: (() => void) | null = null;

  get currentChannel(): string {
    return this.channelSubject.value;
  }

  /** Change de salon et (ré)écoute ses messages. */
  setChannel(channelId: string): void {
    if (!CHANNELS.some((c) => c.id === channelId)) channelId = DEFAULT_CHANNEL;
    if (channelId === this.channelSubject.value && this.messagesUnsubscribe) return;
    this.channelSubject.next(channelId);
    this.subscribe();
  }

  /** Écoute en direct les messages du salon courant (navigateur uniquement). */
  subscribe(): void {
    if (!this.isBrowser) return;
    this.messagesUnsubscribe?.();
    const channelId = this.channelSubject.value;
    const q = query(
      collection(getFirebaseDb(), 'messages'),
      where('channel', '==', channelId),
      orderBy('createdAt', 'asc'),
      limit(200),
    );
    this.messagesUnsubscribe = onSnapshot(q, (snap) => {
      this.messagesSubject.next(
        snap.docs.map((d) => ({ id: d.id, ...(d.data() as ChatMessage) })),
      );
    });
  }

  unsubscribe(): void {
    this.messagesUnsubscribe?.();
    this.messagesUnsubscribe = null;
  }

  /** Envoie un message dans le salon courant. */
  async sendMessage(text: string): Promise<void> {
    const user = this.authService.currentUser;
    const cleanText = text.trim();
    if (!user || !cleanText) return;
    const profile = await this.userService.getProfile(user.uid);
    await addDoc(collection(getFirebaseDb(), 'messages'), {
      authorId: user.uid,
      authorPseudo: profile?.pseudo ?? user.email?.split('@')[0] ?? 'Utilisateur',
      authorAvatar: profile?.avatar ?? '',
      text: cleanText.slice(0, 1000),
      channel: this.channelSubject.value,
      createdAt: serverTimestamp(),
    });
  }
}
