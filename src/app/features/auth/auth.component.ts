import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, PLATFORM_ID, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { UserService } from '../../core/services/user.service';

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.scss',
})
export class AuthComponent {
  private readonly authService = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  mode: 'signup' | 'login' = 'signup';
  pseudo = '';
  email = '';
  password = '';
  avatarDataUrl = '';
  error = '';
  loading = false;

  constructor() {
    this.seoService.setSeo({
      title: 'Connexion — TalkBox',
      description:
        'Rejoins TalkBox, le salon cinéma en direct : crée ton compte et discute films, séries et sorties avec les autres cinéphiles.',
    });
  }

  setMode(mode: 'signup' | 'login'): void {
    this.mode = mode;
    this.error = '';
  }

  async onAvatarPicked(event: Event): Promise<void> {
    if (!this.isBrowser) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      this.avatarDataUrl = await this.userService.compressAvatar(file);
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Image invalide.';
    }
  }

  async submit(): Promise<void> {
    this.error = '';
    if (!this.email.trim() || this.password.length < 6) {
      this.error = 'Renseigne ton e-mail et un mot de passe de 6 caractères minimum.';
      return;
    }
    if (this.mode === 'signup' && !this.pseudo.trim()) {
      this.error = 'Choisis un pseudo.';
      return;
    }
    this.loading = true;
    try {
      if (this.mode === 'signup') {
        await this.authService.signUp(this.pseudo.trim(), this.email.trim(), this.password, this.avatarDataUrl);
      } else {
        await this.authService.signIn(this.email.trim(), this.password);
      }
      await this.router.navigate(['/chat']);
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      this.error =
        code === 'auth/email-already-in-use'
          ? 'Cet e-mail est déjà utilisé. Essaie de te connecter.'
          : code === 'auth/invalid-credential' || code === 'auth/wrong-password'
            ? 'E-mail ou mot de passe incorrect.'
            : code === 'auth/weak-password'
              ? 'Mot de passe trop faible (6 caractères minimum).'
              : 'Impossible de te connecter. Vérifie tes informations et réessaie.';
    } finally {
      this.loading = false;
    }
  }
}
