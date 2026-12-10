import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';
import { UpdateProfileComponent } from './update-profile.component';

/**
 * Profil d'un membre, connecté ou déconnecté, ouvert depuis la liste des
 * connectés ou depuis l'auteur d'un message.
 *
 * - Son propre profil (`isOwn`) : modifiable comme avant — âge,
 *   photo, 5 films et 5 séries préférés (ajout / suppression via
 *   UpdateProfileComponent) — et son adresse e-mail lui est affichée.
 * - Le profil d'un autre utilisateur : lecture seule, âge et films /
 *   séries préférés uniquement. L'e-mail n'y est jamais affiché.
 */
@Component({
  selector: 'app-public-profile',
  standalone: true,
  imports: [CommonModule, UpdateProfileComponent],
  templateUrl: './public-profile.component.html',
  styleUrl: './public-profile.component.scss',
})
export class PublicProfileComponent {
  @Input({ required: true }) member!: UserProfile;
  /** Vrai quand c'est le profil de l'utilisateur connecté lui-même. */
  @Input() isOwn = false;
  @Output() close = new EventEmitter<void>();
  @Output() profileUpdated = new EventEmitter<UserProfile>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  /** L'utilisateur a-t-il renseigné au moins un film ou une série préféré(e) ? */
  get hasFavorites(): boolean {
    return !!(this.member.favoriteMovies?.length || this.member.favoriteSeries?.length);
  }

  initials(name: string | undefined): string {
    return (name || '?').trim().slice(0, 2).toUpperCase();
  }

  /** Couleur de l'utilisateur (stockée, sinon secours stable). */
  memberColor(): string {
    return displayColor(this.member);
  }

  initialsFg(bg: string): string {
    return initialsTextColor(bg);
  }

  onSaved(updated: UserProfile): void {
    this.member = updated;
    this.profileUpdated.emit(updated);
  }
}
