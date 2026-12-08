import { isPlatformBrowser } from '@angular/common';
import { Component, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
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
    this.authService.currentUser$.subscribe((user) => {
      const url = this.router.url;
      if (user && (url === '/auth' || url === '/')) {
        void this.router.navigate(['/chat']);
      } else if (!user && url !== '/auth') {
        void this.router.navigate(['/auth']);
      }
    });
  }
}
