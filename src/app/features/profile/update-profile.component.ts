import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, OnInit, Output, PLATFORM_ID, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UserProfile } from '../../core/models';
import { UserService } from '../../core/services/user.service';

/**
 * Formulaire de mise à jour du profil : âge (facultatif, 13–120 ans) et
 * changement d'avatar. Utilisé dans le menu profil, nulle part ailleurs :
 * il n'y a qu'un seul endroit pour modifier son profil.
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
export class UpdateProfileComponent implements OnInit, OnChanges {
  private readonly userService = inject(UserService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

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

  ngOnInit(): void {
    this.resetDraft();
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
    this.avatarPending.set('');
    this.ageError.set('');
    this.profileMessage.set('');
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
      });
      const updated: UserProfile = {
        ...this.profile,
        age,
        ...(pendingAvatar ? { avatar: pendingAvatar } : {}),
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
