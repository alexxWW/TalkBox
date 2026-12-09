import { Injectable } from '@angular/core';
import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { TmdbAttachment } from '../models';

const TMDB_API = 'https://api.themoviedb.org/3';
const POSTER_BASE = 'https://image.tmdb.org/t/p/w200';
/** On n'attend pas TMDB indéfiniment : passé ce délai, le message part sans jaquette. */
const TMDB_TIMEOUT_MS = 2500;
/** Nombre max de #tags résolus par message. */
const MAX_TAGS_PER_MESSAGE = 3;

/**
 * Recherche de films / séries sur TMDB (The Movie Database).
 *
 * Quand un message contient #Heat, on cherche « Heat » sur TMDB et on
 * joint au message sa jaquette (cliquable vers la page TMDB du film ou
 * de la série). La résolution a lieu à l'envoi, une seule fois : la
 * jaquette est ensuite stockée dans le message Firestore, donc tous les
 * utilisateurs la voient sans refaire la recherche.
 *
 * La clé API TMDB (v3) n'est PAS dans le code : elle est lue dans le
 * document Firestore `config/tmdb` (champ `apiKey`), lisible uniquement
 * par les utilisateurs connectés, et mise en cache après la première
 * lecture. Sans clé (document absent ou vide), la recherche est
 * désactivée et les #tags restent du simple texte — l'envoi n'est jamais
 * bloqué par TMDB. La clé reste visible dans le trafic réseau du
 * navigateur quand l'app appelle TMDB directement : c'est inévitable
 * sans proxy serveur, mais elle n'est ni dans le code ni sur GitHub.
 */
@Injectable({ providedIn: 'root' })
export class TmdbService {
  /** #Mot : un # suivi d'un mot (lettres, chiffres, tirets), sans espace. */
  private static readonly HASHTAG_RE = /#([A-Za-zÀ-ÿ][A-Za-z0-9À-ÿ_-]*)/g;

  /** Clé API lue une seule fois dans Firestore, puis mise en cache. */
  private keyPromise: Promise<string | null> | null = null;

  private getApiKey(): Promise<string | null> {
    if (!this.keyPromise) {
      this.keyPromise = getDoc(doc(getFirebaseDb(), 'config', 'tmdb'))
        .then((snap) => {
          const key = snap.data()?.['apiKey'];
          return typeof key === 'string' && key.length > 0 ? key : null;
        })
        .catch(() => null);
    }
    return this.keyPromise;
  }

  extractHashtags(text: string): string[] {
    const tags = [...text.matchAll(TmdbService.HASHTAG_RE)].map((m) => m[1]);
    return [...new Set(tags)].slice(0, MAX_TAGS_PER_MESSAGE);
  }

  /** Premier film ou série correspondant à la recherche, avec une jaquette. */
  async searchFirst(query: string): Promise<TmdbAttachment | null> {
    const key = await this.getApiKey();
    if (!key || !query) return null;
    const url =
      `${TMDB_API}/search/multi?api_key=${encodeURIComponent(key)}` +
      `&language=fr-FR&query=${encodeURIComponent(query)}&page=1&include_adult=false`;
    const fetchPromise: Promise<TmdbAttachment | null> = fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const results = (data?.results ?? []).filter(
          (r: { media_type?: string; poster_path?: string | null }) =>
            (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path,
        );
        const first = results[0] as
          | { media_type: 'movie' | 'tv'; id: number; title?: string; name?: string; poster_path: string }
          | undefined;
        if (!first) return null;
        const title = first.media_type === 'movie' ? first.title : first.name;
        return {
          tag: query,
          mediaType: first.media_type,
          tmdbId: first.id,
          title: title || query,
          posterUrl: `${POSTER_BASE}${first.poster_path}`,
          url: `https://www.themoviedb.org/${first.media_type}/${first.id}`,
        };
      })
      .catch(() => null);
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), TMDB_TIMEOUT_MS),
    );
    return Promise.race([fetchPromise, timeout]);
  }

  /** Résout tous les #tags d'un message (jaquettes trouvées uniquement). */
  async resolveHashtags(text: string): Promise<TmdbAttachment[]> {
    const tags = this.extractHashtags(text);
    if (tags.length === 0) return [];
    const found = await Promise.all(tags.map((tag) => this.searchFirst(tag)));
    return found.filter((a): a is TmdbAttachment => a !== null);
  }
}
