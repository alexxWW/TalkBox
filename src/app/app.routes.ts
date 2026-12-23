import { Routes } from '@angular/router';
import { AuthComponent } from './features/auth/auth.component';
import { ResetPasswordComponent } from './features/auth/reset-password.component';
import { ChatComponent } from './features/chat/chat.component';

export const routes: Routes = [
  { path: '', redirectTo: 'chat', pathMatch: 'full' },
  {
    path: 'auth',
    component: AuthComponent,
    title: 'Connexion — TalkBox',
  },
  {
    path: 'reset-password',
    component: ResetPasswordComponent,
    title: 'Nouveau mot de passe — TalkBox',
  },
  {
    path: 'chat',
    component: ChatComponent,
    title: 'La Grande Salle Cinéma — TalkBox',
  },
  { path: '**', redirectTo: 'chat' },
];
