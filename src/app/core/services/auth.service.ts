import { Injectable, NgZone, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { getFirebaseAuth } from '../firebase';
import { UserService } from './user.service';
import { randomUserColor } from '../user-color';

/**
 * Authentification Firebase (e-mail / mot de passe).
 * Le mot de passe est haché et géré par Firebase Authentication :
 * il n'est jamais stocké dans Firestore, ni dans le code.
 *
 * Persistance : celle par défaut de Firebase (locale). La session est
 * conservée dans le navigateur : quand l'utilisateur revient, tant que
 * sa session n'a pas expiré, il est reconnecté automatiquement, sans
 * ressaisir ses identifiants (le jeton est rafraîchi tout seul par
 * Firebase ; une reconnexion manuelle n'est demandée que si la session
 * a expiré ou a été révoquée). La « déconnexion à la fermeture de la
 * fenêtre » ne passe donc PAS par l'effacement de la session — sinon
 * il faudrait se reconnecter à chaque retour — mais par la présence
 * (voir UserService.startHeartbeat) : à la fermeture, l'utilisateur
 * sort immédiatement de « Connectés ».
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly ngZone = inject(NgZone);
  private readonly userService = inject(UserService);

  private readonly currentUserSubject = new BehaviorSubject<User | null>(null);
  readonly currentUser$: Observable<User | null> = this.currentUserSubject.asObservable();

  private initialized = false;

  /** À appeler une fois, côté navigateur uniquement (AppComponent). */
  init(): void {
    if (!this.isBrowser || this.initialized) return;
    this.initialized = true;
    // Les rappels Firebase Auth peuvent arriver hors de la zone Angular :
    // sans NgZone.run, les abonnés (avatar, messages…) recevaient les
    // données sans que l'écran se mette à jour — il fallait cliquer
    // pour que l'affichage suive. On force le retour dans la zone.
    onAuthStateChanged(getFirebaseAuth(), (user) =>
      this.ngZone.run(() => this.currentUserSubject.next(user)),
    );
  }

  get currentUser(): User | null {
    return this.currentUserSubject.value;
  }

  /** Inscription : crée le compte Auth puis le profil Firestore (avec une couleur aléatoire). */
  async signUp(pseudo: string, email: string, password: string, avatar: string): Promise<User> {
    const credential = await createUserWithEmailAndPassword(getFirebaseAuth(), email, password);
    await this.userService.createProfile(credential.user.uid, {
      pseudo,
      email,
      avatar: avatar || '',
      color: randomUserColor(),
    });
    return credential.user;
  }

  async signIn(email: string, password: string): Promise<User> {
    const credential = await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
    return credential.user;
  }

  async signOut(): Promise<void> {
    await signOut(getFirebaseAuth());
    this.currentUserSubject.next(null);
  }
}
