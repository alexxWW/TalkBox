import { CommonModule, isPlatformBrowser } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  PLATFORM_ID,
  ViewChild,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FavoriteMedia, TmdbAttachment, UserProfile } from '../../core/models';
import { TmdbService } from '../../core/services/tmdb.service';
import { UserService } from '../../core/services/user.service';

/** Catégorie de favoris : films ou séries (5 maximum chacune). */
type FavoriteKind = 'movies' | 'series';

/**
 * Formulaire de mise à jour du profil : âge (facultatif, 13–120 ans),
 * changement d'avatar et favoris. Utilisé dans le menu profil de
 * l'en-tête et dans la fenêtre profil quand on ouvre son propre
 * profil depuis la liste des connectés — jamais pour un autre
 * utilisateur, dont le profil reste en lecture seule.
 *
 * Changement d'avatar : la nouvelle photo est compressée en JPEG 256 px,
 * puis UserService.updateProfile() écrase le champ Firestore
 * `users.avatar` avec la nouvelle data URL — l'ancien avatar est donc
 * supprimé et remplacé, aucune ancienne copie ne reste.
 */
@Component({
  selector: 'app-update-profile',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './update-profile.component.html',
  styleUrl: './update-profile.component.scss',
})
export class UpdateProfileComponent implements OnInit, OnChanges, OnDestroy {
  private readonly userService = inject(UserService);
  private readonly tmdbService = inject(TmdbService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Nombre max de favoris par catégorie (films / séries). */
  private static readonly MAX_FAVORITES = 5;

  @Input({ required: true }) profile!: UserProfile;
  /** Émis après un enregistrement réussi, avec le profil mis à jour. */
  @Output() saved = new EventEmitter<UserProfile>();

  /** Âge saisi ('' = non renseigné). */
  ageDraft: number | '' | null = '';
  private lastUid: string | undefined;
  // Signaux : ces états sont posés dans des promesses asynchrones ; avec
  // des champs classiques, ils ne s'affichaient qu'au prochain clic.
  ageError = signal('');
  profileMessage = signal('');
  profileSaving = signal(false);
  /** Nouvelle photo d'avatar en attente d'enregistrement (data URL). */
  avatarPending = signal('');

  /** Brouillons des favoris (enregistrés avec le reste du profil). */
  moviesDraft: FavoriteMedia[] = [];
  seriesDraft: FavoriteMedia[] = [];
  /** Texte de la recherche de favoris, par catégorie. */
  moviesQueryText = '';
  seriesQueryText = '';
  /** Recherche ouverte (input visible), par catégorie. */
  moviesSearchOpen = signal(false);
  seriesSearchOpen = signal(false);
  /** Suggestions TMDB pour la recherche en cours, par catégorie. */
  moviesSuggestions = signal<TmdbAttachment[]>([]);
  seriesSuggestions = signal<TmdbAttachment[]>([]);
  /** Suggestion surlignée, par catégorie. */
  moviesActive = signal(0);
  seriesActive = signal(0);
  /** Recherche TMDB en cours : on ignore les réponses périmées. */
  private favoriteSearchId = 0;
  private favoriteTimer: ReturnType<typeof setTimeout> | null = null;

  /** Champs de recherche (pour leur donner le focus à l'ouverture). */
  @ViewChild('moviesSearchInput') private moviesSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('seriesSearchInput') private seriesSearchInput?: ElementRef<HTMLInputElement>;

  ngOnInit(): void {
    this.resetDraft();
  }

  ngOnDestroy(): void {
    if (this.favoriteTimer) clearTimeout(this.favoriteTimer);
  }

  ngOnChanges(): void {
    // Ne réinitialiser que si c'est un autre utilisateur : après un
    // enregistrement, le profil change d'objet mais pas d'utilisateur,
    // et on ne doit pas effacer le message « Profil enregistré. ».
    if (this.profile?.uid !== this.lastUid) {
      this.resetDraft();
    }
  }

  private resetDraft(): void {
    if (!this.profile) return;
    this.lastUid = this.profile.uid;
    this.ageDraft = this.profile.age ?? '';
    this.moviesDraft = [...(this.profile.favoriteMovies ?? [])];
    this.seriesDraft = [...(this.profile.favoriteSeries ?? [])];
    this.closeFavoriteSearch('movies');
    this.closeFavoriteSearch('series');
    this.avatarPending.set('');
    this.ageError.set('');
    this.profileMessage.set('');
  }

  /** Favoris brouillon d'une catégorie. */
  private favorites(kind: FavoriteKind): FavoriteMedia[] {
    return kind === 'movies' ? this.moviesDraft : this.seriesDraft;
  }

  private searchOpen(kind: FavoriteKind): WritableSignal<boolean> {
    return kind === 'movies' ? this.moviesSearchOpen : this.seriesSearchOpen;
  }

  private suggestions(kind: FavoriteKind): WritableSignal<TmdbAttachment[]> {
    return kind === 'movies' ? this.moviesSuggestions : this.seriesSuggestions;
  }

  private active(kind: FavoriteKind): WritableSignal<number> {
    return kind === 'movies' ? this.moviesActive : this.seriesActive;
  }

  private queryText(kind: FavoriteKind): string {
    return kind === 'movies' ? this.moviesQueryText : this.seriesQueryText;
  }

  private setQueryText(kind: FavoriteKind, value: string): void {
    if (kind === 'movies') this.moviesQueryText = value;
    else this.seriesQueryText = value;
  }

  /** Ouvre la recherche de favoris (le « + ») et donne le focus au champ. */
  openFavoriteSearch(kind: FavoriteKind): void {
    this.searchOpen(kind).set(true);
    this.setQueryText(kind, '');
    this.suggestions(kind).set([]);
    this.active(kind).set(0);
    setTimeout(() => {
      const input =
        kind === 'movies'
          ? this.moviesSearchInput?.nativeElement
          : this.seriesSearchInput?.nativeElement;
      input?.focus();
    });
  }

  closeFavoriteSearch(kind: FavoriteKind): void {
    if (this.favoriteTimer) clearTimeout(this.favoriteTimer);
    this.favoriteTimer = null;
    this.searchOpen(kind).set(false);
    this.setQueryText(kind, '');
    this.suggestions(kind).set([]);
  }

  /**
   * Recherche TMDB pendant la frappe (comme pour les #tags) : 2 lettres
   * minimum, petit délai pour ne pas appeler l'API à chaque frappe, et
   * résultats filtrés sur les films ou sur les séries selon la catégorie.
   * Un film / une série déjà dans les favoris n'est pas proposé.
   */
  onFavoriteInput(kind: FavoriteKind): void {
    const query = this.queryText(kind);
    if (this.favoriteTimer) clearTimeout(this.favoriteTimer);
    if (query.trim().length < 2) {
      this.suggestions(kind).set([]);
      return;
    }
    const mediaType = kind === 'movies' ? 'movie' : 'tv';
    this.favoriteTimer = setTimeout(async () => {
      const id = ++this.favoriteSearchId;
      const results = await this.tmdbService.searchSuggestions(query.trim(), mediaType);
      // Une recherche plus récente a pu démarrer entre-temps : on ignore
      // les résultats périmés, sinon la liste afficherait une ancienne frappe.
      if (id !== this.favoriteSearchId) return;
      const owned = new Set(this.favorites(kind).map((f) => f.tmdbId));
      this.suggestions(kind).set(results.filter((r) => !owned.has(r.tmdbId)));
      this.active(kind).set(0);
    }, 300);
  }

  /** Clavier dans la recherche de favoris : flèches, Entrée / Tab, Échap. */
  onFavoriteKeydown(event: KeyboardEvent, kind: FavoriteKind): void {
    const list = this.suggestions(kind)();
    if (list.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.active(kind).set((this.active(kind)() + 1) % list.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.active(kind).set((this.active(kind)() - 1 + list.length) % list.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        this.selectFavorite(list[this.active(kind)()], kind);
        return;
      }
    }
    if (event.key === 'Escape') this.closeFavoriteSearch(kind);
  }

  /** Ajoute le film / la série choisi aux favoris (5 maximum). */
  selectFavorite(item: TmdbAttachment, kind: FavoriteKind): void {
    const list = this.favorites(kind);
    if (list.length >= UpdateProfileComponent.MAX_FAVORITES) return;
    if (list.some((f) => f.tmdbId === item.tmdbId)) return;
    list.push(this.tmdbService.toFavorite(item));
    this.setQueryText(kind, '');
    this.suggestions(kind).set([]);
    this.active(kind).set(0);
    // Liste pleine : on referme la recherche ; sinon elle reste ouverte
    // pour en ajouter un autre.
    if (list.length >= UpdateProfileComponent.MAX_FAVORITES) this.closeFavoriteSearch(kind);
  }

  /**
   * Retire un favori : c'est comme ça qu'on met à jour ses favoris —
   * on enlève celui qu'on ne veut plus, puis on en ajoute un autre
   * avec le « + ».
   */
  removeFavorite(index: number, kind: FavoriteKind): void {
    this.favorites(kind).splice(index, 1);
  }

  async onAvatarPicked(event: Event): Promise<void> {
    if (!this.isBrowser) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      this.avatarPending.set(await this.userService.compressAvatar(file));
      this.profileMessage.set('');
    } catch {
      this.ageError.set("Impossible de lire cette image.");
    }
  }

  async saveProfile(): Promise<void> {
    if (!this.profile?.uid) return;
    this.ageError.set('');
    this.profileMessage.set('');
    // Âge : vide = non renseigné, sinon entier entre 13 et 120 ans.
    let age: number | null = null;
    if (this.ageDraft !== '' && this.ageDraft !== null) {
      const n = Number(this.ageDraft);
      if (!UserService.isValidAge(n)) {
        this.ageError.set("L'âge doit être un nombre entier entre 13 et 120 ans.");
        return;
      }
      age = n;
    }
    const pendingAvatar = this.avatarPending();
    this.profileSaving.set(true);
    try {
      // L'ancien avatar est écrasé par le nouveau (voir UserService.updateAvatar).
      await this.userService.updateProfile(this.profile.uid, {
        age,
        ...(pendingAvatar ? { avatar: pendingAvatar } : {}),
        favoriteMovies: this.moviesDraft,
        favoriteSeries: this.seriesDraft,
      });
      const updated: UserProfile = {
        ...this.profile,
        age,
        ...(pendingAvatar ? { avatar: pendingAvatar } : {}),
        favoriteMovies: this.moviesDraft,
        favoriteSeries: this.seriesDraft,
      };
      this.profile = updated;
      this.avatarPending.set('');
      this.profileMessage.set('Profil enregistré.');
      this.saved.emit(updated);
    } catch {
      this.ageError.set("Impossible d'enregistrer ton profil. Réessaie.");
    } finally {
      this.profileSaving.set(false);
    }
  }
}
