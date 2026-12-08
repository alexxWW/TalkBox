import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth } from 'firebase/auth';
import { Firestore, getFirestore } from 'firebase/firestore';
import { environment } from '../../environments/environment';

/**
 * Point d'entrée unique vers Firebase (SDK modulaire v10).
 * L'initialisation est paresseuse et mise en cache : elle n'a lieu que
 * quand un service en a besoin, jamais pendant le rendu serveur (SSR).
 * `initializeApp` est sûr côté Node, mais Auth / Firestore ne sont
 * utilisés que dans le navigateur (voir les gardes isPlatformBrowser).
 */
let app: FirebaseApp | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (!app) {
    app = getApps().length ? getApps()[0] : initializeApp(environment.firebase);
  }
  return app;
}

export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

export function getFirebaseDb(): Firestore {
  return getFirestore(getFirebaseApp());
}
