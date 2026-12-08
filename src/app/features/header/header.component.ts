import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, HostListener, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { User } from 'firebase/auth';
import { AuthService } from '../../core/services/auth.service';
import { UserService } from '../../core/services/user.service';
import { UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';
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
export class HeaderComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  currentUser: User | null = null;
  currentUserProfile: UserProfile | null = null;

  /** Menu profil ouvert ou fermé. */
  profileMenuOpen = false;

  ngOnInit(): void {
    if (!this.isBrowser) return; // SSR : l'auth démarre dans le navigateur.
    this.authService.currentUser$.subscribe((user) => {
      this.currentUser = user;
      if (!user) {
        this.currentUserProfile = null;
        this.profileMenuOpen = false;
        return;
      }
      void this.loadProfile(user.uid);
    });
  }

  private async loadProfile(uid: string): Promise<void> {
    const profile = await this.userService.getProfile(uid);
    this.currentUserProfile = profile
      ? await this.userService.ensureColor(uid, profile)
      : null;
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
    this.currentUserProfile = profile;
  }

  async logout(): Promise<void> {
    this.closeProfileMenu();
    await this.authService.signOut();
    await this.router.navigate(['/auth']);
  }
}
