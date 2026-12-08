import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';
import { UpdateProfileComponent } from './update-profile.component';

/**
 * Menu profil déroulant : identité de l'utilisateur, formulaire de mise à
 * jour (âge, avatar) et déconnexion. Le formulaire lui-même vit dans
 * UpdateProfileComponent ; ce composant ne fait que l'afficher.
 */
@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, UpdateProfileComponent],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.scss',
})
export class ProfileComponent {
  @Input({ required: true }) profile!: UserProfile;
  @Output() close = new EventEmitter<void>();
  @Output() profileUpdated = new EventEmitter<UserProfile>();
  @Output() logoutRequest = new EventEmitter<void>();

  initials(name: string | undefined): string {
    return (name || '?').trim().slice(0, 2).toUpperCase();
  }

  /** Couleur de l'utilisateur (stockée, sinon secours stable). */
  profileColor(): string {
    return displayColor(this.profile);
  }

  initialsFg(bg: string): string {
    return initialsTextColor(bg);
  }

  onSaved(updated: UserProfile): void {
    this.profile = updated;
    this.profileUpdated.emit(updated);
  }
}
