import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { provideClientHydration } from '@angular/platform-browser';

export const appConfig: ApplicationConfig = {
  providers: [
    // Détection de changement pilotée par Zone.js : l'app était en mode
    // « zoneless » (pas de zone.js dans les dépendances), donc les mises à
    // jour asynchrones — avatar à la connexion, historique des messages,
    // messages d'erreur d'auth — n'étaient affichées qu'au prochain
    // clic ou à la prochaine frappe, quand un événement déclenchait la
    // détection. Avec Zone.js, chaque rappel Firebase ou promesse
    // déclenche l'affichage immédiatement.
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes), provideClientHydration()
  ]
};
