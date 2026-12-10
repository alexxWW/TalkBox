import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  afterRenderEffect,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ChatService } from '../../core/services/chat.service';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { TmdbService } from '../../core/services/tmdb.service';
import { UserService } from '../../core/services/user.service';
import { ChatMessage, GifAttachment, TmdbAttachment, UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';
import { GifPickerComponent } from './gif-picker.component';
import { PublicProfileComponent } from '../profile/public-profile.component';

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [CommonModule, FormsModule, GifPickerComponent, PublicProfileComponent],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly chatService = inject(ChatService);
  private readonly authService = inject(AuthService);
  private readonly tmdbService = inject(TmdbService);
  private readonly userService = inject(UserService);
  private readonly seoService = inject(SeoService);
  private readonly sanitizer = inject(DomSanitizer);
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
   * Profil public ouvert (clic sur un connecté ou sur l'auteur d'un
   * message) : on garde l'uid et on relit le membre dans la liste en
   * direct, pour que l'âge et les favoris restent à jour. L'e-mail
   * n'est jamais affiché dans ce profil.
   */
  private selectedMemberUid = signal<string | null>(null);
  selectedMember = computed(
    () => this.members().find((m) => m.uid === this.selectedMemberUid()) ?? null,
  );

  /** Identifiant de l'utilisateur connecté (pour reconnaître son propre profil). */
  private currentUid = signal<string | null>(null);

  /** Le profil ouvert est-il celui de l'utilisateur connecté ? */
  selectedIsOwn = computed(
    () => !!this.selectedMemberUid() && this.selectedMemberUid() === this.currentUid(),
  );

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

  /**
   * Phase d'arrivée dans le salon : tant que l'utilisateur n'a pas
   * lui-même remonté lire l'historique, on force le bas du fil. Sans
   * ça, à la connexion, le premier rendu défilait en bas, puis les
   * images (GIF, jaquettes) finissaient de charger, la hauteur du fil
   * grandissait, l'événement de défilement qui s'ensuivait coupait le
   * suivi, et on restait planté au milieu du tchat.
   */
  private initialScroll = true;

  /** Dernier geste de défilement de l'utilisateur (molette, tactile, clavier…). */
  private userScrollGestureAt = 0;

  /** Observe la hauteur du fil : tout agrandissement recolle en bas si on suit le dernier message. */
  private messagesResizeObserver: ResizeObserver | null = null;

  /** Liste des messages : on la fait défiler jusqu'en bas quand de nouveaux messages arrivent. */
  @ViewChild('messagesList') private messagesList?: ElementRef<HTMLDivElement>;

  /** Contenu du fil (les messages) : sa hauteur change quand les images chargent. */
  @ViewChild('messagesInner') private messagesInner?: ElementRef<HTMLDivElement>;

  /** Champ de saisie (pour le curseur et l'autocomplétion des @mentions). */
  @ViewChild('composerInput') private composerInput?: ElementRef<HTMLInputElement>;

  /**
   * Mention en cours de saisie : position du « @ » dans le texte, et
   * lettres déjà tapées après lui. -1 = aucune mention en cours.
   */
  private mentionAt = signal(-1);
  private mentionQuery = signal('');
  /** Suggestion surlignée dans la liste (utilisé par le template). */
  mentionActive = signal(0);

  /**
   * #tag en cours de saisie : position du « # » dans le texte, et
   * lettres déjà tapées après lui. -1 = aucun #tag en cours.
   */
  private hashtagAt = signal(-1);
  private hashtagQuery = signal('');
  /** Suggestions TMDB pour le #tag en cours (jaquette, titre, année). */
  hashtagSuggestions = signal<TmdbAttachment[]>([]);
  /** Suggestion surlignée dans la liste (utilisé par le template). */
  hashtagActive = signal(0);
  /** Recherche TMDB en cours : on ignore les réponses périmées. */
  private hashtagSearchId = 0;
  private hashtagTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Jaquettes choisies dans la liste déroulante, par #tag (minuscules) :
   * à l'envoi, c'est la jaquette exacte choisie qui est jointe au
   * message, sans nouvelle recherche TMDB.
   */
  private chosenTmdb = new Map<string, TmdbAttachment>();

  /** Sélecteur de GIFs Giphy ouvert au-dessus du compositeur. */
  gifPickerOpen = signal(false);

  /** Pseudos connus (tous les utilisateurs), en minuscules : pour colorer les @mentions dans les messages. */
  private knownPseudos = computed(() => new Set(this.members().map((m) => m.pseudo.toLowerCase())));

  /**
   * Suggestions de mentions : utilisateurs connectés dont le pseudo
   * commence par ce qui est tapé après le « @ » (insensible à la casse).
   * Ex. @Al → Alex et Alban, @Ale → Alex seul.
   */
  mentionSuggestions = computed(() => {
    if (this.mentionAt() < 0) return [];
    const query = this.mentionQuery().toLowerCase();
    return this.members()
      .filter((m) => this.isOnline(m) && m.pseudo.toLowerCase().startsWith(query))
      .slice(0, 6);
  });

  /**
   * Messages regroupés par jour (date locale du navigateur) : un
   * séparateur avec le jour s'affiche au-dessus de chaque groupe.
   * « Aujourd'hui » pour le jour courant, « Hier - 09/12/2026 » pour
   * la veille, « lundi - 08/12/2026 » pour les jours plus anciens.
   */
  messageGroups = computed(() => {
    const groups: { label: string; messages: ChatMessage[] }[] = [];
    const byKey = new Map<string, { label: string; messages: ChatMessage[] }>();
    for (const message of this.messages()) {
      const date = message.createdAt?.toDate?.() ?? new Date();
      const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
      let group = byKey.get(key);
      if (!group) {
        group = { label: this.dayLabel(date), messages: [] };
        byKey.set(key, group);
        groups.push(group);
      }
      group.messages.push(message);
    }
    return groups;
  });

  private dayLabel(date: Date): string {
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = startOfDay(new Date());
    const day = startOfDay(date);
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    if (day === today) return "Aujourd'hui";
    if (day === today - 86_400_000) return `Hier - ${dd}/${mm}/${yyyy}`;
    const weekday = date.toLocaleDateString('fr-FR', { weekday: 'long' });
    return `${weekday} - ${dd}/${mm}/${yyyy}`;
  }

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
      this.scrollToBottom();
      // À l'arrivée, un second passage à la frame suivante : la mise en
      // page peut encore bouger juste après le premier rendu (images,
      // en-tête), et on veut être directement sur le dernier message.
      if (this.initialScroll) {
        requestAnimationFrame(() => {
          if (this.initialScroll && this.stickToBottom()) this.scrollToBottom();
        });
      }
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
        // la nouvelle liste rendue. À l'arrivée dans le salon
        // (initialScroll), on reste collé en bas quoi qu'il arrive,
        // jusqu'au premier vrai défilement de l'utilisateur vers le haut.
        this.stickToBottom.set(nearBottom || firstLoad || this.initialScroll);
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
        this.currentUid.set(user?.uid ?? null);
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

  ngAfterViewInit(): void {
    if (!this.isBrowser || typeof ResizeObserver === 'undefined') return;
    // Le fil grandit après le premier rendu : GIF et jaquettes qui
    // finissent de charger, en-tête qui se stabilise, fenêtre qui
    // change de taille… À chaque changement de hauteur, si on suit le
    // dernier message, on recolle immédiatement en bas. C'est ce qui
    // garantit d'arriver directement sur le dernier message à la
    // connexion, au lieu de rester au milieu du tchat.
    this.messagesResizeObserver = new ResizeObserver(() => {
      if (this.stickToBottom()) this.scrollToBottom();
    });
    const list = this.messagesList?.nativeElement;
    const inner = this.messagesInner?.nativeElement;
    if (list) this.messagesResizeObserver.observe(list);
    if (inner) this.messagesResizeObserver.observe(inner);
  }

  /** Colle la liste des messages tout en bas, sur le dernier message. */
  private scrollToBottom(): void {
    const list = this.messagesList?.nativeElement;
    if (list) list.scrollTop = list.scrollHeight;
  }

  ngOnDestroy(): void {
    this.messagesResizeObserver?.disconnect();
    this.messagesResizeObserver = null;
    if (this.hashtagTimer) clearTimeout(this.hashtagTimer);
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

  /**
   * Ouvre le profil public d'un utilisateur connecté (âge, films et
   * séries préférés — jamais l'e-mail). Depuis la liste des connectés
   * ou en cliquant l'avatar / le pseudo de l'auteur d'un message.
   */
  openProfile(member: UserProfile): void {
    if (!member.uid || !this.isOnline(member)) return;
    this.selectedMemberUid.set(member.uid);
  }

  /** Même chose depuis un message : on retrouve l'auteur parmi les membres. */
  openAuthorProfile(message: ChatMessage): void {
    const author = this.members().find((m) => m.uid === message.authorId);
    if (author) this.openProfile(author);
  }

  /** L'auteur de ce message est-il connecté (profil consultable) ? */
  isAuthorOnline(message: ChatMessage): boolean {
    const author = this.members().find((m) => m.uid === message.authorId);
    return !!author && this.isOnline(author);
  }

  closeProfile(): void {
    this.selectedMemberUid.set(null);
  }

  /** Profil personnel enregistré depuis la fenêtre profil : on garde la copie locale à jour. */
  onOwnProfileUpdated(updated: UserProfile): void {
    this.currentUserProfile = updated;
  }

  async send(): Promise<void> {
    const text = this.newMessage.trim();
    if (!text) return;
    this.newMessage = '';
    this.mentionAt.set(-1);
    this.mentionQuery.set('');
    this.clearHashtag();
    this.gifPickerOpen.set(false);
    const chosen = [...this.chosenTmdb.values()];
    this.chosenTmdb.clear();
    try {
      await this.chatService.sendMessage(text, chosen);
      // Après un envoi, on veut voir son message : on suit le bas,
      // le défilement a lieu au rendu suivant (afterRenderEffect).
      this.stickToBottom.set(true);
    } catch {
      this.error.set("Impossible d'envoyer ce message. Réessaie.");
    }
  }

  /** Ouvre / ferme le sélecteur GIF (ferme aussi les suggestions @ et #). */
  toggleGifPicker(): void {
    const open = !this.gifPickerOpen();
    this.gifPickerOpen.set(open);
    if (open) {
      this.mentionAt.set(-1);
      this.clearHashtag();
    }
  }

  closeGifPicker(): void {
    this.gifPickerOpen.set(false);
  }

  /**
   * Envoie le GIF choisi, avec le texte en cours de saisie s'il y en a
   * un (sinon le GIF part seul). Le sélecteur se referme.
   */
  async sendGif(gif: GifAttachment): Promise<void> {
    const text = this.newMessage.trim();
    this.newMessage = '';
    this.mentionAt.set(-1);
    this.mentionQuery.set('');
    this.clearHashtag();
    this.gifPickerOpen.set(false);
    const chosen = [...this.chosenTmdb.values()];
    this.chosenTmdb.clear();
    try {
      await this.chatService.sendMessage(text, chosen, gif);
      this.stickToBottom.set(true);
    } catch {
      this.error.set("Impossible d'envoyer ce GIF. Réessaie.");
    }
  }

  /**
   * Rendu d'un message : le texte est d'abord échappé (c'est une saisie
   * utilisateur, jamais du HTML brut), puis on colore les @mentions
   * d'utilisateurs connus en rouge et on transforme les #tags qui ont
   * une jaquette TMDB en lien doré vers la page du film / de la série.
   */
  renderMessage(message: ChatMessage): SafeHtml {
    const escaped = message.text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const known = this.knownPseudos();
    let html = escaped.replace(/@([A-Za-z0-9À-ÿ_.-]+)/g, (match, pseudo: string) =>
      known.has(pseudo.toLowerCase()) ? `<span class="mention">@${pseudo}</span>` : match,
    );
    const byTag = new Map((message.tmdb ?? []).map((a) => [a.tag.toLowerCase(), a]));
    html = html.replace(/#([A-Za-zÀ-ÿ][A-Za-z0-9À-ÿ_-]*)/g, (match, tag: string) => {
      const attachment = byTag.get(tag.toLowerCase());
      return attachment
        ? `<a class="hashtag" href="${attachment.url}" target="_blank" rel="noopener">#${tag}</a>`
        : match;
    });
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  /**
   * À chaque frappe dans le compositeur : repère un « @ » ou un « # »
   * en cours de saisie (le dernier des deux avant le curseur, en début
   * de mot) et met à jour la requête qui filtre les suggestions. Un
   * seul menu à la fois : c'est le token le plus proche du curseur qui
   * gagne.
   */
  onComposerInput(): void {
    // Retour à la saisie : le sélecteur GIF se referme.
    this.gifPickerOpen.set(false);
    const input = this.composerInput?.nativeElement;
    if (!input) {
      this.mentionAt.set(-1);
      this.clearHashtag();
      return;
    }
    const caret = input.selectionStart ?? this.newMessage.length;
    const before = this.newMessage.slice(0, caret);
    const at = before.lastIndexOf('@');
    const hash = before.lastIndexOf('#');
    if (hash > at) {
      this.mentionAt.set(-1);
      if (hash < 0 || (hash > 0 && !/\s/.test(before[hash - 1]))) {
        this.clearHashtag();
        return;
      }
      const query = before.slice(hash + 1);
      if (!/^[A-Za-z0-9À-ÿ_-]*$/.test(query)) {
        this.clearHashtag();
        return;
      }
      this.hashtagAt.set(hash);
      this.hashtagQuery.set(query);
      this.hashtagActive.set(0);
      this.scheduleHashtagSearch(query);
      return;
    }
    this.clearHashtag();
    if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) {
      this.mentionAt.set(-1);
      return;
    }
    const query = before.slice(at + 1);
    if (!/^[A-Za-z0-9À-ÿ_.-]*$/.test(query)) {
      this.mentionAt.set(-1);
      return;
    }
    this.mentionAt.set(at);
    this.mentionQuery.set(query);
    this.mentionActive.set(0);
  }

  /**
   * Recherche TMDB pour le #tag en cours, avec un petit délai pour ne
   * pas appeler l'API à chaque frappe. La liste se filtre donc au fur
   * et à mesure que le texte se précise.
   */
  private scheduleHashtagSearch(query: string): void {
    if (this.hashtagTimer) clearTimeout(this.hashtagTimer);
    if (query.length < 2) {
      this.hashtagSuggestions.set([]);
      return;
    }
    this.hashtagTimer = setTimeout(async () => {
      const id = ++this.hashtagSearchId;
      const results = await this.tmdbService.searchSuggestions(query);
      // Une recherche plus récente a pu démarrer entre-temps : on ignore
      // les résultats périmés, sinon la liste afficherait une ancienne frappe.
      if (id !== this.hashtagSearchId) return;
      this.hashtagSuggestions.set(results);
      this.hashtagActive.set(0);
    }, 300);
  }

  private clearHashtag(): void {
    if (this.hashtagTimer) clearTimeout(this.hashtagTimer);
    this.hashtagTimer = null;
    this.hashtagAt.set(-1);
    this.hashtagQuery.set('');
    this.hashtagSuggestions.set([]);
  }

  /** Clavier dans le compositeur quand les suggestions sont ouvertes : flèches, Entrée / Tab, Échap. */
  onComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.gifPickerOpen()) {
      event.preventDefault();
      this.gifPickerOpen.set(false);
      return;
    }
    const mentionList = this.mentionSuggestions();
    if (mentionList.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.mentionActive.set((this.mentionActive() + 1) % mentionList.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.mentionActive.set(
          (this.mentionActive() - 1 + mentionList.length) % mentionList.length,
        );
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        this.selectMention(mentionList[this.mentionActive()]);
        return;
      }
    }
    const hashtagList = this.hashtagSuggestions();
    if (hashtagList.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.hashtagActive.set((this.hashtagActive() + 1) % hashtagList.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.hashtagActive.set(
          (this.hashtagActive() - 1 + hashtagList.length) % hashtagList.length,
        );
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        this.selectHashtag(hashtagList[this.hashtagActive()]);
        return;
      }
    }
    if (event.key === 'Escape') {
      this.mentionAt.set(-1);
      this.clearHashtag();
    }
  }

  /** Insère le pseudo choisi à la place du « @… » en cours de saisie. */
  selectMention(user: UserProfile): void {
    const input = this.composerInput?.nativeElement;
    const at = this.mentionAt();
    if (at < 0) return;
    const caret = input?.selectionStart ?? this.newMessage.length;
    const before = this.newMessage.slice(0, at);
    const after = this.newMessage.slice(caret);
    this.newMessage = `${before}@${user.pseudo} ${after}`;
    this.mentionAt.set(-1);
    this.mentionQuery.set('');
    const pos = before.length + user.pseudo.length + 2;
    setTimeout(() => {
      input?.focus();
      input?.setSelectionRange(pos, pos);
    });
  }

  /**
   * Insère le film / la série choisi à la place du « #… » en cours de
   * saisie, sous forme de #tag (sans espaces : #LeSeigneurDesAnneaux).
   * La jaquette exacte choisie est mémorisée pour l'envoi.
   */
  selectHashtag(item: TmdbAttachment): void {
    const input = this.composerInput?.nativeElement;
    const at = this.hashtagAt();
    if (at < 0) return;
    const caret = input?.selectionStart ?? this.newMessage.length;
    const before = this.newMessage.slice(0, at);
    const after = this.newMessage.slice(caret);
    const tag = this.tmdbService.toTag(item.title);
    if (!tag) return;
    this.newMessage = `${before}#${tag} ${after}`;
    this.chosenTmdb.set(tag.toLowerCase(), { ...item, tag });
    this.clearHashtag();
    const pos = before.length + tag.length + 2;
    setTimeout(() => {
      input?.focus();
      input?.setSelectionRange(pos, pos);
    });
  }

  /** Geste de défilement de l'utilisateur (molette, tactile, barre, clavier). */
  onUserScrollGesture(): void {
    this.userScrollGestureAt = Date.now();
  }

  /**
   * Défilement de la liste : remonter lire l'historique coupe le suivi
   * du dernier message ; redescendre tout en bas le réactive.
   *
   * Piège corrigé : à l'arrivée dans le salon, les images qui
   * finissent de charger agrandissent le fil et déclenchent aussi cet
   * événement, alors que l'utilisateur n'a rien touché — on se
   * retrouvait au milieu du tchat, suivi coupé. Pendant la phase
   * d'arrivée (initialScroll), seul un vrai geste de l'utilisateur
   * vers le haut coupe le suivi ; sinon on recolle en bas.
   */
  onMessagesScroll(): void {
    const list = this.messagesList?.nativeElement;
    if (!list) return;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 150;
    if (nearBottom) {
      this.stickToBottom.set(true);
      return;
    }
    const userGesture = Date.now() - this.userScrollGestureAt < 1500;
    if (this.initialScroll && !userGesture) {
      this.stickToBottom.set(true);
      this.scrollToBottom();
      return;
    }
    this.initialScroll = false;
    this.stickToBottom.set(false);
  }

  /**
   * Un GIF vient de finir de charger : si sa hauteur réelle dépasse
   * celle réservée avant chargement (messages anciens sans dimensions
   * connues), le bas du fil a glissé hors de vue. Quand l'utilisateur
   * suit le dernier message, on recolle en bas ; s'il lit l'historique
   * plus haut, on ne touche à rien.
   */
  onMediaLoad(): void {
    if (!this.isBrowser || !this.stickToBottom()) return;
    const list = this.messagesList?.nativeElement;
    if (list) list.scrollTop = list.scrollHeight;
  }

}
