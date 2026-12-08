import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { CHANNELS } from '../../core/services/chat.service';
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

  readonly channels = CHANNELS;
  messages: ChatMessage[] = [];
  members: UserProfile[] = [];
  currentChannel = 'general';
  currentUserProfile: UserProfile | null = null;
  newMessage = '';
  error = '';
  membersOpen = false;

  constructor() {
    this.seoService.setSeo({
      title: 'La Grande Salle Cinéma — TalkBox',
      description:
        'Discute films, séries, sorties et coups de cœur en direct dans La Grande Salle Cinéma de TalkBox, le salon des cinéphiles.',
    });
  }

  ngOnInit(): void {
    if (!this.isBrowser) return; // SSR : on rend une salle vide, le direct démarre dans le navigateur.
    this.subscriptions.add(
      this.chatService.messages$.subscribe((messages) => (this.messages = messages)),
    );
    this.subscriptions.add(
      this.chatService.channel$.subscribe((channel) => (this.currentChannel = channel)),
    );
    this.subscriptions.add(
      this.userService.users$.subscribe((users) => (this.members = users)),
    );
    this.subscriptions.add(
      this.authService.currentUser$.subscribe(async (user) => {
        if (!user) {
          await this.router.navigate(['/auth']);
          return;
        }
        const profile = await this.userService.getProfile(user.uid);
        // Ancien profil sans couleur : on lui en attribue une et on l'enregistre.
        this.currentUserProfile = profile ? await this.userService.ensureColor(user.uid, profile) : null;
        this.userService.startHeartbeat(user.uid);
      }),
    );
    this.chatService.subscribe();
    this.userService.watchUsers();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.chatService.unsubscribe();
    this.userService.stopHeartbeat();
    this.userService.stopWatchingUsers();
  }

  get currentChannelLabel(): string {
    return this.channels.find((c) => c.id === this.currentChannel)?.label ?? 'Général Cinéma';
  }

  get onlineCount(): number {
    const now = Date.now();
    return this.members.filter((m) => {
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

  changeChannel(channelId: string): void {
    this.chatService.setChannel(channelId);
    this.membersOpen = false;
  }

  onChannelSelected(event: Event): void {
    const select = event.target as HTMLSelectElement | null;
    if (select?.value) this.changeChannel(select.value);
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
    } catch {
      this.error = "Impossible d'envoyer ce message. Réessaie.";
    }
  }

  async logout(): Promise<void> {
    await this.authService.signOut();
    await this.router.navigate(['/auth']);
  }
}
