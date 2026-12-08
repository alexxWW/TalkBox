import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, HostListener, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { User } from 'firebase/auth';
import { AuthService } from './core/services/auth.service';
import { SeoService } from './core/services/seo.service';
import { UserService } from './core/services/user.service';
import { UserProfile } from './core/models';
import { displayColor, initialsTextColor } from './core/user-color';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly title = 'TalkBox';

  currentUser: User | null = null;
  currentUserProfile: UserProfile | null = null;

  /** Menu profil ouvert ou fermé. */
  profileMenuOpen = false;
  /** Âge saisi dans le menu profil ('' = non renseigné). */
  ageDraft: number | '' | null = '';
  ageError = '';
  profileMessage = '';
  profileSaving = false;
  /** Nouvelle photo d'avatar en attente d'enregistrement (data URL). */
  avatarPending = '';

  ngOnInit(): void {
    this.seoService.setSeo({
      title: 'TalkBox — Le salon cinéma en direct',
      description:
        'TalkBox, le chat cinéma en direct : discute films, séries, sorties et coups de cœur avec les autres cinéphiles, en live.',
    });
    if (!this.isBrowser) return; // SSR : l'auth et les redirections démarrent dans le navigateur.
    this.authService.init();
    this.authService.currentUser$.subscribe((user) => {
      this.currentUser = user;
      const url = this.router.url;
      if (user && (url === '/auth' || url === '/')) {
        void this.router.navigate(['/chat']);
      } else if (!user && url !== '/auth') {
        this.currentUserProfile = null;
        this.profileMenuOpen = false;
        void this.router.navigate(['/auth']);
      }
      if (user) void this.loadProfile(user.uid);
    });
  }

  private async loadProfile(uid: string): Promise<void> {
    const profile = await this.userService.getProfile(uid);
    this.currentUserProfile = profile
      ? await this.userService.ensureColor(uid, profile)
      : null;
    this.ageDraft = this.currentUserProfile?.age ?? '';
    this.avatarPending = '';
    this.ageError = '';
    this.profileMessage = '';
  }

  initials(name: string | undefined): string {
    return (name || '?').trim().slice(0, 2).toUpperCase();
  }

  /** Couleur de l'utilisateur connecté (stockée, sinon secours stable). */
  profileColor(): string {
    return this.currentUserProfile
      ? displayColor(this.currentUserProfile)
      : '#e50914';
  }

  initialsFg(bg: string): string {
    return initialsTextColor(bg);
  }

  toggleProfileMenu(): void {
    if (!this.currentUser) {
      void this.router.navigate(['/auth']);
      return;
    }
    this.profileMenuOpen = !this.profileMenuOpen;
    if (this.profileMenuOpen) {
      this.ageDraft = this.currentUserProfile?.age ?? '';
      this.ageError = '';
      this.profileMessage = '';
    }
  }

  closeProfileMenu(): void {
    this.profileMenuOpen = false;
  }

  /** Échap ferme le menu profil. */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeProfileMenu();
  }

  async onProfileAvatarPicked(event: Event): Promise<void> {
    if (!this.isBrowser) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      this.avatarPending = await this.userService.compressAvatar(file);
      this.profileMessage = '';
    } catch {
      this.ageError = "Impossible de lire cette image.";
    }
  }

  async saveProfile(): Promise<void> {
    if (!this.currentUser || !this.currentUserProfile) return;
    this.ageError = '';
    this.profileMessage = '';
    // Âge : vide = non renseigné, sinon entier entre 13 et 120 ans.
    let age: number | null = null;
    if (this.ageDraft !== '' && this.ageDraft !== null) {
      const n = Number(this.ageDraft);
      if (!Number.isInteger(n) || n < 13 || n > 120) {
        this.ageError = "L'âge doit être un nombre entier entre 13 et 120 ans.";
        return;
      }
      age = n;
    }
    this.profileSaving = true;
    try {
      // L'ancien avatar est écrasé par le nouveau (voir UserService.updateAvatar).
      await this.userService.updateProfile(this.currentUser.uid, {
        age,
        ...(this.avatarPending ? { avatar: this.avatarPending } : {}),
      });
      this.currentUserProfile = {
        ...this.currentUserProfile,
        age,
        ...(this.avatarPending ? { avatar: this.avatarPending } : {}),
      };
      this.avatarPending = '';
      this.profileMessage = 'Profil enregistré.';
    } catch {
      this.ageError = "Impossible d'enregistrer ton profil. Réessaie.";
    } finally {
      this.profileSaving = false;
    }
  }

  async logout(): Promise<void> {
    this.closeProfileMenu();
    await this.authService.signOut();
    await this.router.navigate(['/auth']);
  }
}
