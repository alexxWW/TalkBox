import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { UserProfile } from '../../core/models';
import { displayColor, initialsTextColor } from '../../core/user-color';

/**
 * Profil public d'un utilisateur connecté, en lecture seule : pseudo,
 * avatar, âge et films / séries préférés. L'e-mail n'est jamais affiché
 * ici — il reste privé, visible uniquement par son propriétaire dans
 * son propre menu profil (ProfileComponent).
 */
@Component({
  selector: 'app-public-profile',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './public-profile.component.html',
  styleUrl: './public-profile.component.scss',
})
export class PublicProfileComponent {
  @Input({ required: true }) member!: UserProfile;
  @Output() close = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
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
}
