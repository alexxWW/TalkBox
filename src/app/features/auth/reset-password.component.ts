import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, OnInit, PLATFORM_ID, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';

/**
 * Page de changement de mot de passe, cible du lien reçu par e-mail
 * (`/reset-password?mode=resetPassword&oobCode=…`). Le code est
 * vérifié auprès de Firebase dès l'arrivée : lien expiré ou déjà
 * utilisé = message clair, jamais un formulaire qui échoue en silence.
 * Après le changement, retour à la connexion avec le nouveau mot de
 * passe.
 */
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.scss',
})
export class ResetPasswordComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly seoService = inject(SeoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** checking = vérification du lien, ready = formulaire, invalid = lien mort, done = mot de passe changé. */
  state = signal<'checking' | 'ready' | 'invalid' | 'done'>('checking');
  /** E-mail du compte concerné (renvoyé par la vérification du code). */
  accountEmail = signal('');
  password = '';
  confirmPassword = '';
  error = signal('');
  loading = signal(false);

  private code = '';

  constructor() {
    this.seoService.setSeo({
      title: 'Nouveau mot de passe — TalkBox',
      description: 'Choisis un nouveau mot de passe pour ton compte TalkBox.',
    });
  }

  async ngOnInit(): Promise<void> {
    if (!this.isBrowser) return;
    this.code = this.route.snapshot.queryParamMap.get('oobCode') ?? '';
    if (!this.code) {
      this.state.set('invalid');
      return;
    }
    try {
      const email = await this.authService.verifyPasswordReset(this.code);
      this.accountEmail.set(email);
      this.state.set('ready');
    } catch {
      this.state.set('invalid');
    }
  }

  async submit(): Promise<void> {
    this.error.set('');
    if (this.password.length < 6) {
      this.error.set('Mot de passe trop faible (6 caractères minimum).');
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.error.set('Les deux mots de passe ne correspondent pas.');
      return;
    }
    this.loading.set(true);
    try {
      await this.authService.confirmPasswordReset(this.code, this.password);
      this.state.set('done');
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code === 'auth/weak-password') {
        this.error.set('Mot de passe trop faible (6 caractères minimum).');
      } else if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        this.state.set('invalid');
      } else {
        this.error.set('Impossible de changer le mot de passe. Réessaie.');
      }
    } finally {
      this.loading.set(false);
    }
  }

  async goLogin(): Promise<void> {
    await this.router.navigate(['/auth']);
  }
}
