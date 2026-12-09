import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  afterRenderEffect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ChatService } from '../../core/services/chat.service';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { UserService } from '../../core/services/user.service';
import { ChatMessage, UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements OnInit, OnDestroy {
  private readonly chatService = inject(ChatService);
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly subscriptions = new Subscription();

  // Une seule salle pour le moment : les salons ont été retirés.
  // ChatService reste sur son salon par défaut (« general »).
  // Signaux : l'historique et les erreurs doivent s'afficher dès qu'ils
  // arrivent, même si la mise à jour vient d'un rappel asynchrone hors
  // détection de changement — un champ classique restait invisible
  // jusqu'au prochain clic ou à la prochaine frappe.
  messages = signal<ChatMessage[]>([]);
  members = signal<UserProfile[]>([]);
  currentUserProfile: UserProfile | null = null;
  newMessage = '';
  error = signal('');
  membersOpen = false;

  /**
   * Faut-il suivre le dernier message ? Oui au départ, oui quand
   * l'utilisateur était déjà en bas, non quand il remonte lire
   * l'historique (voir onMessagesScroll). Un signal : le défilement est
   * déclenché par le rendu lui-même (afterRenderEffect), jamais par un
   * minuteur — les tentatives avec requestAnimationFrame défilaient avant
   * que la nouvelle liste soit rendue, donc sur une hauteur périmée, et
   * la liste restait en haut.
   */
  private stickToBottom = signal(true);

  /** Liste des messages : on la fait défiler jusqu'en bas quand de nouveaux messages arrivent. */
  @ViewChild('messagesList') private messagesList?: ElementRef<HTMLDivElement>;

  constructor() {
    this.seoService.setSeo({
      title: 'La Grande Salle Cinéma — TalkBox',
      description:
        'Discute films, séries, sorties et coups de cœur en direct dans La Grande Salle Cinéma de TalkBox, le salon des cinéphiles.',
    });
    // Défilement après chaque rendu de la liste : la hauteur mesurée est
    // alors celle des messages affichés, pas celle d'avant le rendu.
    afterRenderEffect(() => {
      // Lecture des signaux : l'effet se relance quand ils changent.
      const hasMessages = this.messages().length > 0;
      const follow = this.stickToBottom();
      if (!this.isBrowser || !hasMessages || !follow) return;
      const list = this.messagesList?.nativeElement;
      if (list) list.scrollTop = list.scrollHeight;
    });
  }

  ngOnInit(): void {
    if (!this.isBrowser) return; // SSR : on rend une salle vide, le direct démarre dans le navigateur.
    this.subscriptions.add(
      this.chatService.messages$.subscribe((messages) => {
        // On mémorise si l'utilisateur était déjà en bas avant l'arrivée
        // des nouveaux messages : s'il lisait l'historique plus haut, on
        // ne le fait pas sauter en bas contre son gré.
        const list = this.messagesList?.nativeElement;
        const nearBottom =
          !list || list.scrollHeight - list.scrollTop - list.clientHeight < 150;
        const firstLoad = this.messages().length === 0;
        this.messages.set(messages);
        // Le défilement lui-même a lieu dans afterRenderEffect, une fois
        // la nouvelle liste rendue.
        this.stickToBottom.set(nearBottom || firstLoad);
      }),
    );
    this.subscriptions.add(
      this.chatService.loadError$.subscribe((loadError) => this.error.set(loadError)),
    );
    this.subscriptions.add(
      this.userService.users$.subscribe((users) => this.members.set(users)),
    );
    this.subscriptions.add(
      this.authService.currentUser$.subscribe(async (user) => {
        if (!user) {
          this.chatService.unsubscribe();
          await this.router.navigate(['/auth']);
          return;
        }
        const profile = await this.userService.getProfile(user.uid);
        // Ancien profil sans couleur : on lui en attribue une et on l'enregistre.
        this.currentUserProfile = profile ? await this.userService.ensureColor(user.uid, profile) : null;
        this.userService.startHeartbeat(user.uid);
        // On ne s'abonne aux messages qu'une fois connecté : avant la
        // restauration de la session, Firestore refuse la lecture et le
        // listener mourrait sans réessayer — le salon restait vide.
        this.chatService.subscribe();
      }),
    );
    this.userService.watchUsers();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.chatService.unsubscribe();
    this.userService.stopHeartbeat();
    this.userService.stopWatchingUsers();
  }

  get onlineCount(): number {
    const now = Date.now();
    return this.members().filter((m) => {
      const last = m.lastSeen?.toDate?.().getTime() ?? 0;
      return now - last < 120_000;
    }).length;
  }

  isOnline(member: UserProfile): boolean {
    const last = member.lastSeen?.toDate?.().getTime() ?? 0;
    return Date.now() - last < 120_000;
  }

  initials(name: string | undefined): string {
    return (name || '?').trim().slice(0, 2).toUpperCase();
  }

  /** Couleur d'un membre (stockée, sinon secours stable sur son uid/pseudo). */
  memberColor(member: UserProfile): string {
    return displayColor(member);
  }

  /** Couleur de l'auteur d'un message (copiée à l'envoi, sinon secours stable). */
  messageColor(message: ChatMessage): string {
    return message.authorColor || displayColor({ uid: message.authorId, pseudo: message.authorPseudo });
  }

  /** Couleur du texte des initiales sur un fond de couleur. */
  initialsFg(bg: string): string {
    return initialsTextColor(bg);
  }

  formatTime(message: ChatMessage): string {
    try {
      const date = message.createdAt?.toDate?.() ?? new Date();
      return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  toggleMembers(): void {
    this.membersOpen = !this.membersOpen;
  }

  closeMembers(): void {
    this.membersOpen = false;
  }

  async send(): Promise<void> {
    const text = this.newMessage.trim();
    if (!text) return;
    this.newMessage = '';
    try {
      await this.chatService.sendMessage(text);
      // Après un envoi, on veut voir son message : on suit le bas,
      // le défilement a lieu au rendu suivant (afterRenderEffect).
      this.stickToBottom.set(true);
    } catch {
      this.error.set("Impossible d'envoyer ce message. Réessaie.");
    }
  }

  /**
   * Défilement manuel de l'utilisateur : remonter lire l'historique
   * coupe le suivi du dernier message ; redescendre tout en bas le
   * réactive. (Le défilement fait par afterRenderEffect déclenche aussi
   * cet événement, mais il remet la même valeur : aucun rebond.)
   */
  onMessagesScroll(): void {
    const list = this.messagesList?.nativeElement;
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 150;
    this.stickToBottom.set(nearBottom);
  }

}
