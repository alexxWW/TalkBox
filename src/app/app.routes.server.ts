import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  // Pages publiques : pré-rendues pour le référencement.
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'auth', renderMode: RenderMode.Prerender },
  // Le salon est dynamique (contenu en direct) : rendu serveur à la demande.
  { path: 'chat', renderMode: RenderMode.Server },
  { path: '**', renderMode: RenderMode.Server },
];
