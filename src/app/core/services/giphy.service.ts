import { Injectable } from '@angular/core';
import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { GifAttachment } from '../models';

const GIPHY_API = 'https://api.giphy.com/v1/gifs';
/** On n'attend pas Giphy indéfiniment : passé ce délai, la liste reste vide. */
const GIPHY_TIMEOUT_MS = 2500;
/** GIFs affichés dans le sélecteur. */
const MAX_GIFS = 24;
/** Longueur minimale de la frappe avant de lancer une recherche. */
const MIN_SEARCH_QUERY = 2;

/**
 * Recherche de GIFs sur Giphy.
 *
 * Le sélecteur GIF du compositeur affiche d'abord les GIFs en tendance,
 * puis les résultats de la recherche tapée. Le GIF choisi est envoyé
 * comme message (avec ou sans texte) et stocké dans le message
 * Firestore : tous les utilisateurs le voient sans refaire la recherche.
 *
 * La clé API Giphy n'est PAS dans le code : elle est lue dans le
 * document Firestore `config/giphy` (champ `apiKey`), lisible uniquement
 * par les utilisateurs connectés, et mise en cache après la première
 * lecture. Sans clé (document absent ou vide), le sélecteur reste vide
 * — l'envoi de messages texte n'est jamais bloqué par Giphy. La clé
 * reste visible dans le trafic réseau du navigateur quand l'app appelle
 * Giphy directement : c'est inévitable sans proxy serveur, mais elle
 * n'est ni dans le code ni sur GitHub.
 */
@Injectable({ providedIn: 'root' })
export class GiphyService {
  /** Clé API lue une seule fois dans Firestore, puis mise en cache. */
  private keyPromise: Promise<string | null> | null = null;

  private getApiKey(): Promise<string | null> {
    if (!this.keyPromise) {
      this.keyPromise = getDoc(doc(getFirebaseDb(), 'config', 'giphy'))
        .then((snap) => {
          const key = snap.data()?.['apiKey'];
          return typeof key === 'string' && key.length > 0 ? key : null;
        })
        .catch(() => null);
    }
    return this.keyPromise;
  }

  /** GIFs en tendance sur Giphy. */
  async trending(limit = MAX_GIFS): Promise<GifAttachment[]> {
    const key = await this.getApiKey();
    if (!key) return [];
    const url =
      `${GIPHY_API}/trending?api_key=${encodeURIComponent(key)}` +
      `&limit=${limit}&rating=g`;
    return this.fetchGifs(url);
  }

  /** Recherche de GIFs par mots-clés (2 lettres minimum). */
  async search(query: string, limit = MAX_GIFS): Promise<GifAttachment[]> {
    if (query.trim().length < MIN_SEARCH_QUERY) return [];
    const key = await this.getApiKey();
    if (!key) return [];
    const url =
      `${GIPHY_API}/search?api_key=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query.trim())}&limit=${limit}&rating=g&lang=fr`;
    return this.fetchGifs(url);
  }

  private async fetchGifs(url: string): Promise<GifAttachment[]> {
    const fetchPromise: Promise<GifAttachment[]> = fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) =>
        (data?.data ?? [])
          .filter((g: { images?: { fixed_width?: { url?: string } } }) => g.images?.fixed_width?.url)
          .map(
            (g: {
              id: string;
              title?: string;
              images: {
                fixed_width: { url: string; width?: string; height?: string };
                downsized_medium?: { url?: string; width?: string; height?: string };
                original?: { url?: string; width?: string; height?: string };
              };
            }) => {
              // Grand format pour le tchat (le 200 px seul s'affichait
              // trop petit), avec ses dimensions : elles servent à
              // réserver la hauteur du GIF avant son chargement.
              const display =
                g.images.downsized_medium?.url
                  ? g.images.downsized_medium
                  : g.images.original?.url
                    ? g.images.original
                    : g.images.fixed_width;
              const width = display.width ? parseInt(display.width, 10) : NaN;
              const height = display.height ? parseInt(display.height, 10) : NaN;
              return {
                giphyId: g.id,
                title: g.title || 'GIF',
                // Vignette légère pour le sélecteur.
                url: g.images.fixed_width.url,
                displayUrl: display.url,
                ...(Number.isFinite(width) && Number.isFinite(height) ? { width, height } : {}),
              };
            },
          ),
      )
      .catch(() => []);
    const timeout = new Promise<GifAttachment[]>((resolve) =>
      setTimeout(() => resolve([]), GIPHY_TIMEOUT_MS),
    );
    return Promise.race([fetchPromise, timeout]);
  }
}
