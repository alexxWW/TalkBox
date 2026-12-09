import { Injectable, NgZone, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { FavoriteMedia, UserProfile } from '../models';
import { displayColor, randomUserColor } from '../user-color';

const AVATAR_SIZE = 256;

/**
 * Profils utilisateurs Firestore (collection `users`).
 * Règles : lecture si connecté, écriture uniquement sur son propre profil.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly ngZone = inject(NgZone);

  private readonly usersSubject = new BehaviorSubject<UserProfile[]>([]);
  readonly users$: Observable<UserProfile[]> = this.usersSubject.asObservable();

  /** Profil de l'utilisateur connecté, suivi en direct (doc Firestore). */
  private readonly profileSubject = new BehaviorSubject<UserProfile | null>(null);
  readonly profile$: Observable<UserProfile | null> = this.profileSubject.asObservable();
  private profileUnsubscribe: (() => void) | null = null;
  private watchedProfileUid: string | null = null;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pagehideHandler: (() => void) | null = null;
  private visibilityHandler: (() => void) | null = null;
  private pageshowHandler: ((event: PageTransitionEvent) => void) | null = null;
  private usersUnsubscribe: (() => void) | null = null;

  /**
   * Cache mémoire des profils déjà lus : l'envoi d'un message ne doit pas
   * attendre une lecture Firestore à chaque fois (c'était une cause de délai).
   */
  private readonly profileCache = new Map<string, UserProfile>();

  async createProfile(
    uid: string,
    profile: Pick<UserProfile, 'pseudo' | 'email' | 'avatar'> & { color?: string },
  ): Promise<void> {
    const color = profile.color || randomUserColor();
    const data = {
      pseudo: profile.pseudo,
      email: profile.email,
      avatar: profile.avatar || '',
      color,
      createdAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
    };
    await setDoc(doc(getFirebaseDb(), 'users', uid), data);
    // Cache : les horodatages serveur ne sont pas encore connus, on met null.
    this.profileCache.set(uid, { uid, ...data, createdAt: null, lastSeen: null });
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    const cached = this.profileCache.get(uid);
    if (cached) return cached;
    const snap = await getDoc(doc(getFirebaseDb(), 'users', uid));
    if (!snap.exists()) return null;
    const profile = { uid: snap.id, ...(snap.data() as UserProfile) };
    this.profileCache.set(uid, profile);
    return profile;
  }

  /**
   * Anciens profils sans couleur : attribue une couleur aléatoire à la
   * première connexion et l'enregistre dans Firestore (stable ensuite).
   */
  async ensureColor(uid: string, profile: UserProfile): Promise<UserProfile> {
    if (profile.color) return profile;
    const color = randomUserColor();
    try {
      await updateDoc(doc(getFirebaseDb(), 'users', uid), { color });
    } catch {
      // Écriture impossible (règles, réseau) : on garde la couleur en mémoire.
    }
    const updated = { ...profile, color };
    this.profileCache.set(uid, updated);
    return updated;
  }

  /** Couleur à afficher pour un utilisateur (couleur stockée, sinon secours stable). */
  displayColor(profile: Pick<UserProfile, 'color' | 'uid' | 'pseudo'>): string {
    return displayColor(profile);
  }

  /**
   * Met à jour le profil (âge et/ou avatar) d'un utilisateur.
   * Seuls les champs fournis sont écrits ; un champ absent n'est pas touché.
   * L'âge `null` efface la valeur (champ facultatif).
   */
  async updateProfile(
    uid: string,
    patch: {
      age?: number | null;
      avatar?: string;
      favoriteMovies?: FavoriteMedia[];
      favoriteSeries?: FavoriteMedia[];
    },
  ): Promise<void> {
    const data: Record<string, unknown> = {};
    if ('age' in patch) data['age'] = patch.age ?? null;
    if (patch.avatar !== undefined) data['avatar'] = patch.avatar;
    if (patch.favoriteMovies !== undefined) data['favoriteMovies'] = patch.favoriteMovies;
    if (patch.favoriteSeries !== undefined) data['favoriteSeries'] = patch.favoriteSeries;
    if (Object.keys(data).length === 0) return;
    await updateDoc(doc(getFirebaseDb(), 'users', uid), data);
    const cached = this.profileCache.get(uid);
    if (cached) this.profileCache.set(uid, { ...cached, ...data } as UserProfile);
  }

  /** Âge valide ? Entier entre 13 et 120 ans, ou null (non renseigné). */
  static isValidAge(age: number | null): boolean {
    return age === null || (Number.isInteger(age) && age >= 13 && age <= 120);
  }

  async updateAge(uid: string, age: number | null): Promise<void> {
    if (!UserService.isValidAge(age)) {
      throw new Error("L'âge doit être un nombre entier entre 13 et 120 ans.");
    }
    await this.updateProfile(uid, { age });
  }

  /**
   * Remplace l'avatar par une nouvelle photo.
   *
   * Dans l'architecture actuelle, l'avatar est une data URL stockée dans le
   * champ Firestore `users.avatar` : l'écriture écrase l'ancienne valeur,
   * qui disparaît donc complètement — aucun ancien fichier ne reste.
   * Si un jour l'avatar passait par Firebase Storage avec un champ
   * `avatarStoragePath`, il faudrait supprimer l'ancien objet Storage
   * (deleteObject) AVANT d'écrire le nouveau, pour ne pas laisser
   * d'orphelin ; sans Storage pour l'instant, l'écrasement du champ suffit.
   */
  async updateAvatar(uid: string, avatarDataUrl: string): Promise<void> {
    await this.updateProfile(uid, { avatar: avatarDataUrl });
  }

  /** Met à jour `lastSeen` (présence « en ligne »). */
  async touchLastSeen(uid: string): Promise<void> {
    try {
      await updateDoc(doc(getFirebaseDb(), 'users', uid), { lastSeen: serverTimestamp() });
    } catch {
      // Profil pas encore créé : on ignore, il sera créé à l'inscription.
    }
  }

  /** Battements de présence toutes les 30 s, navigateur uniquement. */
  startHeartbeat(uid: string): void {
    if (!this.isBrowser) return;
    this.stopHeartbeat();
    void this.touchLastSeen(uid);
    this.startHeartbeatInterval(uid);
    // Fermeture de la fenêtre : l'utilisateur est déconnecté du salon
    // immédiatement (il sort de « Connectés » sans attendre l'expiration
    // du battement). Sa session Firebase, elle, est conservée : à son
    // retour, tant qu'elle n'a pas expiré, il est reconnecté
    // automatiquement, sans ressaisir ses identifiants.
    this.pagehideHandler = () => {
      this.stopHeartbeat();
      void this.markOffline(uid);
    };
    window.addEventListener('pagehide', this.pagehideHandler);
    // Quitter l'app (autre onglet, autre appli) : la page est encore
    // vivante mais cachée, donc l'écriture « hors ligne » a le temps
    // d'aboutir — bien plus fiable que `pagehide`, où la page est déjà
    // en train de mourir et l'écriture asynchrone n'aboutit souvent
    // pas (c'est pour ça qu'un utilisateur fermé restait affiché en
    // ligne jusqu'à l'expiration du battement). Au retour, on se
    // signale en ligne et le battement reprend, sans reconnexion.
    this.visibilityHandler = () => {
      if (document.hidden) {
        this.stopHeartbeatInterval();
        void this.markOffline(uid);
      } else {
        void this.touchLastSeen(uid);
        this.startHeartbeatInterval(uid);
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
    // Retour depuis le cache arrière (bfcache) : on se signale en ligne.
    this.pageshowHandler = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void this.touchLastSeen(uid);
        this.startHeartbeatInterval(uid);
      }
    };
    window.addEventListener('pageshow', this.pageshowHandler);
  }

  private startHeartbeatInterval(uid: string): void {
    this.stopHeartbeatInterval();
    this.heartbeatTimer = setInterval(() => void this.touchLastSeen(uid), 30_000);
  }

  private stopHeartbeatInterval(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  stopHeartbeat(): void {
    this.stopHeartbeatInterval();
    if (this.pagehideHandler) {
      window.removeEventListener('pagehide', this.pagehideHandler);
      this.pagehideHandler = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.pageshowHandler) {
      window.removeEventListener('pageshow', this.pageshowHandler);
      this.pageshowHandler = null;
    }
  }

  /**
   * Marque l'utilisateur hors ligne immédiatement (`lastSeen` très
   * ancien). En dernier recours, si l'écriture n'aboutit pas (page déjà
   * tuée), l'expiration du battement (2 min) prend le relais.
   */
  async markOffline(uid: string): Promise<void> {
    try {
      await updateDoc(doc(getFirebaseDb(), 'users', uid), { lastSeen: new Date(0) });
    } catch {
      // Déconnexion en cours : on ignore, le battement expirera tout seul.
    }
  }

  /**
   * Écoute en direct le profil d'un utilisateur (navigateur uniquement).
   * L'avatar de l'en-tête doit s'afficher dès qu'il existe : une lecture
   * unique (getDoc) peut arriver trop tôt ou rester sur une valeur
   * périmée, alors que ce listener pousse chaque changement du document
   * — y compris un avatar ajouté depuis le menu profil ou un autre onglet.
   */
  watchProfile(uid: string): void {
    if (!this.isBrowser) return;
    if (this.profileUnsubscribe && this.watchedProfileUid === uid) return;
    this.profileUnsubscribe?.();
    this.watchedProfileUid = uid;
    this.profileUnsubscribe = onSnapshot(
      doc(getFirebaseDb(), 'users', uid),
      (snap) => {
        // Retour dans la zone Angular : sinon l'en-tête reçoit le profil
        // (et son avatar) sans se réafficher jusqu'au prochain clic.
        this.ngZone.run(() => {
          if (!snap.exists()) {
            this.profileSubject.next(null);
            return;
          }
          const profile = { uid: snap.id, ...(snap.data() as UserProfile) };
          this.profileCache.set(uid, profile);
          this.profileSubject.next(profile);
        });
      },
      () => {
        // Lecture en direct impossible (règles, réseau) : la lecture
        // unique de getProfile() reste le repli.
      },
    );
  }

  stopWatchingProfile(): void {
    this.profileUnsubscribe?.();
    this.profileUnsubscribe = null;
    this.watchedProfileUid = null;
  }

  /** Écoute en direct la liste des membres (navigateur uniquement). */
  watchUsers(): void {
    if (!this.isBrowser || this.usersUnsubscribe) return;
    this.usersUnsubscribe = onSnapshot(collection(getFirebaseDb(), 'users'), (snap) => {
      // Retour dans la zone Angular, comme pour watchProfile.
      this.ngZone.run(() => {
        const users = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as UserProfile) }));
        users.sort((a, b) => (a.pseudo || '').localeCompare(b.pseudo || ''));
        this.usersSubject.next(users);
      });
    });
  }

  stopWatchingUsers(): void {
    this.usersUnsubscribe?.();
    this.usersUnsubscribe = null;
  }

  /**
   * Compresse une photo en avatar JPEG 256 px max (data URL).
   * Navigateur uniquement : utilise Image + canvas.
   */
  compressAvatar(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, AVATAR_SIZE / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Impossible de lire cette image."));
      };
      img.src = url;
    });
  }
}
