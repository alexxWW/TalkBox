import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.scss',
})
export class AuthComponent {
  private readonly authService = inject(AuthService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);

  mode: 'signup' | 'login' | 'reset' = 'signup';
  pseudo = '';
  email = '';
  password = '';
  // Signaux : le message d'erreur et l'état de chargement sont posés dans
  // des promesses asynchrones (Firebase Auth) ; avec un champ classique,
  // ils ne s'affichaient qu'au prochain clic, avec un long délai apparent.
  error = signal('');
  /** Message de confirmation (lien de réinitialisation envoyé). */
  success = signal('');
  loading = signal(false);

  constructor() {
    this.seoService.setSeo({
      title: 'Connexion — TalkBox',
      description:
        'Rejoins TalkBox, le salon cinéma en direct : crée ton compte et discute films, séries et sorties avec les autres cinéphiles.',
    });
  }

  setMode(mode: 'signup' | 'login' | 'reset'): void {
    this.mode = mode;
    this.error.set('');
    this.success.set('');
  }

  async submit(): Promise<void> {
    this.error.set('');
    this.success.set('');
    if (this.mode === 'reset') {
      await this.submitReset();
      return;
    }
    if (!this.email.trim() || this.password.length < 6) {
      this.error.set('Renseigne ton e-mail et un mot de passe de 6 caractères minimum.');
      return;
    }
    if (this.mode === 'signup' && !this.pseudo.trim()) {
      this.error.set('Choisis un pseudo.');
      return;
    }
    this.loading.set(true);
    try {
      if (this.mode === 'signup') {
        // Pas d'avatar à l'inscription : il s'ajoute ensuite, dans le menu profil.
        await this.authService.signUp(this.pseudo.trim(), this.email.trim(), this.password, '');
      } else {
        await this.authService.signIn(this.email.trim(), this.password);
      }
      await this.router.navigate(['/chat']);
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      const message = (e as Error).message ?? '';
      this.error.set(
        code === 'auth/email-already-in-use' ||
        code === 'auth/email-already-exists' ||
        /already in use/i.test(message)
          ? "Cette adresse e-mail existe déjà. Essaie de te connecter avec ce compte."
          : code === 'auth/invalid-credential' || code === 'auth/wrong-password'
            ? 'E-mail ou mot de passe incorrect.'
            : code === 'auth/weak-password'
              ? 'Mot de passe trop faible (6 caractères minimum).'
              : 'Impossible de te connecter. Vérifie tes informations et réessaie.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Envoi du lien de réinitialisation. Message volontairement neutre :
   * que l'adresse corresponde ou non à un compte, on confirme l'envoi
   * de la même façon (on ne révèle pas quelles adresses ont un compte).
   * Seules les erreurs de forme (e-mail invalide) ou d'abus (trop de
   * demandes) sont affichées.
   */
  private async submitReset(): Promise<void> {
    const email = this.email.trim();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      this.error.set('Renseigne une adresse e-mail valide.');
      return;
    }
    this.loading.set(true);
    try {
      await this.authService.sendPasswordReset(email);
      this.success.set(
        'Si un compte existe pour cet e-mail, un lien de réinitialisation vient de partir. ' +
          'Clique dessus pour choisir un nouveau mot de passe. ' +
          'Pense à vérifier tes courriers indésirables si tu ne le vois pas d’ici quelques minutes.',
      );
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code === 'auth/user-not-found') {
        // Même message neutre que pour un compte existant.
        this.success.set(
          'Si un compte existe pour cet e-mail, un lien de réinitialisation vient de partir. ' +
            'Clique dessus pour choisir un nouveau mot de passe. ' +
            'Pense à vérifier tes courriers indésirables si tu ne le vois pas d’ici quelques minutes.',
        );
      } else if (code === 'auth/too-many-requests') {
        this.error.set('Trop de demandes pour le moment. Réessaie dans quelques minutes.');
      } else {
        this.error.set('Impossible d’envoyer le lien pour le moment. Réessaie.');
      }
    } finally {
      this.loading.set(false);
    }
  }
}
