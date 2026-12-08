import { Component, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { SeoService } from './core/services/seo.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly seoService = inject(SeoService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly title = 'TalkBox';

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
