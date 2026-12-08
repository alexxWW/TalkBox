import { Injectable, PLATFORM_ID, inject } from '@angular/core';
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
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly userService = inject(UserService);

  private readonly currentUserSubject = new BehaviorSubject<User | null>(null);
  readonly currentUser$: Observable<User | null> = this.currentUserSubject.asObservable();

  private initialized = false;

  /** À appeler une fois, côté navigateur uniquement (AppComponent). */
  init(): void {
    if (!this.isBrowser || this.initialized) return;
    this.initialized = true;
    onAuthStateChanged(getFirebaseAuth(), (user) => this.currentUserSubject.next(user));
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
