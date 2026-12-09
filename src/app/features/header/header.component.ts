import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { User } from 'firebase/auth';
import { AuthService } from '../../core/services/auth.service';
import { UserService } from '../../core/services/user.service';
import { UserProfile } from '../../core/models';
import { ProfileComponent } from '../profile/profile.component';

/**
 * En-tête de TalkBox : logo, navigation, avatar cliquable en haut à droite
 * et menu profil. Toute la logique d'en-tête vit ici, pas dans App.
 */
@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule, RouterLink, ProfileComponent],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
})
export class HeaderComponent implements OnInit, OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly subscriptions = new Subscription();

  currentUser: User | null = null;
  /**
   * Profil affiché (dont l'avatar) : un signal, pas un champ classique.
   * Un signal réaffiche l'en-tête dès qu'il change, même si la mise à jour
   * arrive hors détection de changement (rappel Firebase asynchrone) —
   * c'est ce qui manquait : l'avatar restait blanc jusqu'au prochain clic.
   */
  currentUserProfile = signal<UserProfile | null>(null);

  /** Menu profil ouvert ou fermé. */
  profileMenuOpen = false;

  ngOnInit(): void {
    if (!this.isBrowser) return; // SSR : l'auth démarre dans le navigateur.
    this.subscriptions.add(
      this.authService.currentUser$.subscribe((user) => {
        this.currentUser = user;
        if (!user) {
          this.currentUserProfile.set(null);
          this.profileMenuOpen = false;
          this.userService.stopWatchingProfile();
          return;
        }
        void this.loadProfile(user.uid);
        // Écoute en direct démarrée une fois connecté (lecture Firestore
        // réservée aux connectés) : voir ci-dessous.
        this.userService.watchUsers();
        this.userService.watchProfile(user.uid);
      }),
    );
    // L'avatar doit s'afficher dès qu'il existe, sans clic : on écoute
    // le profil en direct. Dès que Firestore renvoie le profil de
    // l'utilisateur connecté (avec son avatar), l'en-tête se met à jour
    // toute seule — et aussi après un changement d'avatar.
    this.subscriptions.add(
      this.userService.profile$.subscribe((profile) => {
        if (profile) this.currentUserProfile.set(profile);
      }),
    );
    this.subscriptions.add(
      this.userService.users$.subscribe((users) => {
        if (!this.currentUser) return;
        const mine = users.find((u) => u.uid === this.currentUser?.uid);
        if (mine) this.currentUserProfile.set(mine);
      }),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.userService.stopWatchingProfile();
  }

  private async loadProfile(uid: string): Promise<void> {
    const profile = await this.userService.getProfile(uid);
    // Ne pas écraser un profil déjà reçu en direct par une lecture plus ancienne.
    const current = this.currentUserProfile();
    if (current?.uid === uid && current.avatar) return;
    this.currentUserProfile.set(
      profile ? await this.userService.ensureColor(uid, profile) : null,
    );
  }

  toggleProfileMenu(): void {
    if (!this.currentUser) {
      void this.router.navigate(['/auth']);
      return;
    }
    this.profileMenuOpen = !this.profileMenuOpen;
  }

  closeProfileMenu(): void {
    this.profileMenuOpen = false;
  }

  /** Échap ferme le menu profil. */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeProfileMenu();
  }

  onProfileUpdated(profile: UserProfile): void {
    this.currentUserProfile.set(profile);
  }

  async logout(): Promise<void> {
    this.closeProfileMenu();
    await this.authService.signOut();
    await this.router.navigate(['/auth']);
  }
}
