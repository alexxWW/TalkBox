import { isPlatformBrowser } from '@angular/common';
import { Component, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { SeoService } from './core/services/seo.service';
import { HeaderComponent } from './features/header/header.component';

/**
 * Coquille de l'application : en-tête + zone de routage + pied de page.
 * Aucune logique métier ici : l'en-tête vit dans HeaderComponent, le menu
 * profil dans ProfileComponent, la mise à jour du profil dans
 * UpdateProfileComponent, le chat dans ChatComponent, l'auth dans
 * AuthComponent. App ne fait que démarrer l'auth et rediriger selon
 * l'état de connexion (routage, pas une feature).
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, HeaderComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  ngOnInit(): void {
    this.seoService.setSeo({
      title: 'TalkBox — Le salon cinéma en direct',
      description:
        'TalkBox, le chat cinéma en direct : discute films, séries, sorties et coups de cœur avec les autres cinéphiles, en live.',
    });
    if (!this.isBrowser) return; // SSR : l'auth et les redirections démarrent dans le navigateur.
    this.authService.init();
    // La redirection se décide sur l'état de connexion ET sur la route
    // réellement atteinte : elle est donc réévaluée à chaque changement
    // d'utilisateur et à la fin de chaque navigation. Au premier
    // chargement, l'état de connexion peut arriver avant la fin de la
    // navigation initiale, quand router.url vaut encore « / » — juger
    // à ce moment-là envoyait à tort vers /auth les liens profonds,
    // notamment /reset-password (le lien de l'e-mail de mot de passe
    // oublié, ouvert déconnecté).
    let latestUser: import('firebase/auth').User | null = null;
    let userKnown = false;
    // Aucune décision avant la fin de la première navigation : avant
    // elle, router.url vaut encore « / » et on redirigerait à tort
    // vers /auth un lien profond public (/reset-password) en cours
    // d'ouverture.
    let firstNavigationDone = false;
    const evaluate = () => {
      if (!userKnown || !firstNavigationDone) return;
      const path = this.router.url.split('?')[0];
      // Pages publiques : connexion / inscription, et la page de
      // nouveau mot de passe — par définition, on y arrive déconnecté
      // depuis le lien reçu par e-mail, elle ne doit surtout pas
      // rediriger vers /auth.
      const publicPath = path === '/auth' || path === '/reset-password';
      if (latestUser && (path === '/auth' || path === '/')) {
        void this.router.navigate(['/chat']);
      } else if (!latestUser && !publicPath) {
        void this.router.navigate(['/auth']);
      }
    };
    this.authService.currentUser$.subscribe((user) => {
      latestUser = user;
      userKnown = true;
      evaluate();
    });
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        firstNavigationDone = true;
        evaluate();
      });
  }
}
