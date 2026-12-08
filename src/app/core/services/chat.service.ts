import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { Channel, ChatMessage } from '../models';
import { displayColor } from '../user-color';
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
 * authorId, aucune modification, suppression uniquement des messages
 * de plus de 60 jours (rétention de 2 mois).
 */
export const MESSAGE_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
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

  /** Identifiants des messages anciens déjà effacés (ou en cours). */
  private readonly cleanedOldIds = new Set<string>();

  /**
   * Messages envoyés mais pas encore confirmés par le serveur.
   * Ils s'affichent tout de suite (affichage optimiste) et sont retirés
   * dès que le snapshot serveur les contient (déduplication ci-dessous).
   */
  private pendingMessages: ChatMessage[] = [];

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

  /**
   * Écoute en direct les messages du salon courant (navigateur uniquement).
   * Un seul listener actif à la fois : `subscribe()` désabonne l'ancien
   * avant d'en créer un nouveau, et onSnapshot est un flux persistant
   * (streaming Firestore, proche d'un WebSocket) — aucun polling.
   */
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
      const server = snap.docs.map((d) => ({ id: d.id, ...(d.data() as ChatMessage) }));
      // Rétention de 2 mois : les messages de plus de 60 jours sont
      // effacés de Firestore et ne s'affichent plus.
      const cutoff = Date.now() - MESSAGE_RETENTION_MS;
      const fresh = server.filter((m) => {
        const at = m.createdAt?.toDate?.().getTime() ?? 0;
        return at === 0 || at >= cutoff;
      });
      this.cleanupOldMessages(server, cutoff);
      this.messagesSubject.next([...fresh, ...this.unconfirmedPending(fresh, channelId)]);
    });
  }

  /** Efface de Firestore les messages de plus de 60 jours (une fois chacun). */
  private cleanupOldMessages(server: ChatMessage[], cutoff: number): void {
    for (const m of server) {
      const id = m.id as string | undefined;
      const at = m.createdAt?.toDate?.().getTime() ?? 0;
      if (!id || at === 0 || at >= cutoff || this.cleanedOldIds.has(id)) continue;
      this.cleanedOldIds.add(id);
      void deleteDoc(doc(getFirebaseDb(), 'messages', id)).catch(() => {
        // Échec (règles, réseau) : on réessaiera au prochain snapshot.
        this.cleanedOldIds.delete(id);
      });
    }
  }

  /**
   * Messages optimistes pas encore visibles côté serveur : un message
   * optimiste est confirmé dès qu'un message serveur du même auteur, même
   * texte et même salon arrive avec un horodatage proche (60 s).
   */
  private unconfirmedPending(server: ChatMessage[], channelId: string): ChatMessage[] {
    return this.pendingMessages.filter((p) => {
      if (p.channel !== channelId) return false;
      const pendingAt = p.createdAt?.toDate?.().getTime() ?? 0;
      return !server.some((s) => {
        if (s.authorId !== p.authorId || s.text !== p.text || s.channel !== p.channel) return false;
        const serverAt = s.createdAt?.toDate?.().getTime() ?? 0;
        return Math.abs(serverAt - pendingAt) < 60_000;
      });
    });
  }

  /** Réémet la liste affichée sans un message optimiste retiré. */
  private dropPending(pendingId: string): void {
    this.pendingMessages = this.pendingMessages.filter((p) => p.id !== pendingId);
    this.messagesSubject.next(this.messagesSubject.value.filter((m) => m.id !== pendingId));
  }

  unsubscribe(): void {
    this.messagesUnsubscribe?.();
    this.messagesUnsubscribe = null;
    this.pendingMessages = [];
  }

  /**
   * Envoie un message dans le salon courant.
   *
   * Immédiateté : le message s'affiche tout de suite (affichage optimiste,
   * horodatage client), sans attendre le serveur. L'écriture Firestore
   * part en arrière-plan ; le snapshot en direct remplacera ensuite le
   * message optimiste par sa version serveur, sans rechargement complet.
   * Le profil est lu depuis le cache mémoire (UserService) : plus de lecture
   * Firestore avant chaque envoi — c'était une cause concrète du délai.
   */
  async sendMessage(text: string): Promise<void> {
    const user = this.authService.currentUser;
    const cleanText = text.trim();
    if (!user || !cleanText) return;
    const profile = await this.userService.getProfile(user.uid);
    const color = profile?.color ?? displayColor({ uid: user.uid });
    const channel = this.channelSubject.value;
    const pending: ChatMessage = {
      id: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      authorId: user.uid,
      authorPseudo: profile?.pseudo ?? user.email?.split('@')[0] ?? 'Utilisateur',
      authorAvatar: profile?.avatar ?? '',
      authorColor: color,
      text: cleanText.slice(0, 1000),
      channel,
      createdAt: Timestamp.now(),
      pending: true,
    };
    this.pendingMessages.push(pending);
    this.messagesSubject.next([...this.messagesSubject.value, pending]);
    try {
      await addDoc(collection(getFirebaseDb(), 'messages'), {
        authorId: pending.authorId,
        authorPseudo: pending.authorPseudo,
        authorAvatar: pending.authorAvatar,
        authorColor: pending.authorColor,
        text: pending.text,
        channel: pending.channel,
        createdAt: serverTimestamp(),
      });
      // Succès : on laisse le message optimiste en place, le snapshot
      // serveur le remplacera (déduplication dans unconfirmedPending).
    } catch (e) {
      this.dropPending(pending.id as string);
      throw e;
    }
  }
}
