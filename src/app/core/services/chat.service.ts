import { Injectable, NgZone, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { Channel, ChatMessage, GifAttachment, TmdbAttachment } from '../models';
import { displayColor } from '../user-color';
import { AuthService } from './auth.service';
import { TmdbService } from './tmdb.service';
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
  private readonly ngZone = inject(NgZone);
  private readonly authService = inject(AuthService);
  private readonly tmdbService = inject(TmdbService);
  private readonly userService = inject(UserService);

  private readonly messagesSubject = new BehaviorSubject<ChatMessage[]>([]);
  readonly messages$: Observable<ChatMessage[]> = this.messagesSubject.asObservable();

  /** Erreur de chargement des messages (règles, index, réseau) : ne jamais échouer en silence. */
  private readonly loadErrorSubject = new BehaviorSubject<string>('');
  readonly loadError$: Observable<string> = this.loadErrorSubject.asObservable();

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
   *
   * Deux pièges corrigés ici :
   * - La lecture Firestore exige d'être connecté : si `subscribe()` est
   *   appelé avant que la session soit restaurée, la requête est refusée
   *   et le listener meurt sans jamais réessayer — le salon restait vide.
   *   On ne s'abonne donc que si un utilisateur est connecté, et
   *   ChatComponent (ré)appelle `subscribe()` à chaque connexion.
   * - Les messages envoyés avant l'arrivée du champ `channel` n'en ont
   *   pas : un filtre `where('channel', '==', ...)` les excluait tous.
   *   On lit donc les messages triés par date et on filtre le salon
   *   côté client, en traitant un `channel` absent comme « general ».
   */
  subscribe(): void {
    if (!this.isBrowser || !this.authService.currentUser) return;
    this.messagesUnsubscribe?.();
    const channelId = this.channelSubject.value;
    // limitToLast (et non limit) : avec un tri ascendant, limit(200)
    // renverrait les 200 plus anciens messages et les nouveaux
    // deviendraient invisibles dès le 201e. Ici on garde les 200
    // plus récents, toujours affichés du plus ancien au plus récent.
    const q = query(
      collection(getFirebaseDb(), 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(200),
    );
    this.messagesUnsubscribe = onSnapshot(
      q,
      (snap) => {
        // Retour dans la zone Angular : sinon les messages arrivaient
        // sans que la liste se réaffiche jusqu'au prochain clic.
        this.ngZone.run(() => {
          const server = snap.docs.map((d) => {
            const data = d.data() as ChatMessage;
            // Message ancien sans salon : il appartient à la salle unique.
            return { id: d.id, ...data, channel: data.channel ?? DEFAULT_CHANNEL };
          });
          const channelMessages = server.filter((m) => m.channel === channelId);
          // Rétention de 2 mois : les messages de plus de 60 jours sont
          // effacés de Firestore et ne s'affichent plus.
          const cutoff = Date.now() - MESSAGE_RETENTION_MS;
          const fresh = channelMessages.filter((m) => {
            const at = m.createdAt?.toDate?.().getTime() ?? 0;
            return at === 0 || at >= cutoff;
          });
          this.cleanupOldMessages(server, cutoff);
          this.loadErrorSubject.next('');
          this.messagesSubject.next([...fresh, ...this.unconfirmedPending(fresh, channelId)]);
        });
      },
      (err) => {
        this.ngZone.run(() =>
          this.loadErrorSubject.next(
            "Impossible de charger les messages. Réessaie en rechargeant la page.",
          ),
        );
        console.error('TalkBox: chargement des messages impossible', err);
      },
    );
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
   * texte, même GIF et même salon arrive avec un horodatage proche (60 s).
   */
  private unconfirmedPending(server: ChatMessage[], channelId: string): ChatMessage[] {
    return this.pendingMessages.filter((p) => {
      if (p.channel !== channelId) return false;
      const pendingAt = p.createdAt?.toDate?.().getTime() ?? 0;
      return !server.some((s) => {
        if (
          s.authorId !== p.authorId ||
          s.text !== p.text ||
          s.channel !== p.channel ||
          (s.gif?.url ?? '') !== (p.gif?.url ?? '')
        ) {
          return false;
        }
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
   * Envoie un message dans le salon courant, avec ou sans GIF Giphy.
   * Un message avec GIF seul (sans texte) est autorisé.
   *
   * Immédiateté : le message s'affiche tout de suite (affichage optimiste,
   * horodatage client), sans attendre le serveur. L'écriture Firestore
   * part en arrière-plan ; le snapshot en direct remplacera ensuite le
   * message optimiste par sa version serveur, sans rechargement complet.
   * Le profil est lu depuis le cache mémoire (UserService) : plus de lecture
   * Firestore avant chaque envoi — c'était une cause concrète du délai.
   */
  async sendMessage(
    text: string,
    chosenTmdb: TmdbAttachment[] = [],
    gif?: GifAttachment,
  ): Promise<void> {
    const user = this.authService.currentUser;
    const cleanText = text.trim();
    if (!user || (!cleanText && !gif)) return;
    const profile = await this.userService.getProfile(user.uid);
    const color = profile?.color ?? displayColor({ uid: user.uid });
    const channel = this.channelSubject.value;
    // Jaquettes TMDB : résolues avant l'envoi (avec un délai max, puis
    // le message part sans jaquette), pour qu'elles soient dans le
    // message optimiste comme dans le document Firestore — les règles
    // interdisent de modifier un message après sa création. Les #tags
    // choisis dans la liste déroulante gardent leur jaquette exacte
    // (`chosenTmdb`), sans nouvelle recherche.
    const tmdb = await this.tmdbService.resolveHashtags(cleanText.slice(0, 1000), chosenTmdb);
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
      ...(gif ? { gif } : {}),
      ...(tmdb.length > 0 ? { tmdb } : {}),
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
        ...(gif ? { gif } : {}),
        ...(tmdb.length > 0 ? { tmdb } : {}),
      });
      // Succès : on laisse le message optimiste en place, le snapshot
      // serveur le remplacera (déduplication dans unconfirmedPending).
    } catch (e) {
      this.dropPending(pending.id as string);
      throw e;
    }
  }
}
