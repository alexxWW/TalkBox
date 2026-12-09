import { Injectable } from '@angular/core';
import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseDb } from '../firebase';
import { FavoriteMedia, TmdbAttachment } from '../models';

const TMDB_API = 'https://api.themoviedb.org/3';
const POSTER_BASE = 'https://image.tmdb.org/t/p/w200';
/** On n'attend pas TMDB indéfiniment : passé ce délai, le message part sans jaquette. */
const TMDB_TIMEOUT_MS = 2500;
/** Nombre max de #tags résolus par message. */
const MAX_TAGS_PER_MESSAGE = 3;
/** Suggestions affichées dans la liste déroulante des #tags. */
const MAX_SUGGESTIONS = 6;
/** Longueur minimale de la frappe avant de proposer des suggestions. */
const MIN_SUGGESTION_QUERY = 2;

/** Normalise pour la comparaison : minuscules, sans accents. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Recherche de films / séries sur TMDB (The Movie Database).
 *
 * Quand un message contient #Heat, on cherche « Heat » sur TMDB et on
 * joint au message sa jaquette (cliquable vers la page TMDB du film ou
 * de la série). La résolution a lieu à l'envoi, une seule fois : la
 * jaquette est ensuite stockée dans le message Firestore, donc tous les
 * utilisateurs la voient sans refaire la recherche.
 *
 * Pendant la frappe, searchSuggestions propose une liste déroulante de
 * films / séries dont le titre commence par ce qui est tapé après le
 * « # » ; le choix est mémorisé et sa jaquette exacte est jointe à
 * l'envoi, sans nouvelle recherche.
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

  /** Titre → texte de #tag : sans espaces ni caractères hors hashtag. */
  toTag(title: string): string {
    return title.replace(/[^A-Za-z0-9À-ÿ_-]/g, '');
  }

  /** Recherche films / séries sur TMDB (les plus pertinents d'abord). */
  async search(query: string, limit = 8): Promise<TmdbAttachment[]> {
    const key = await this.getApiKey();
    if (!key || !query) return [];
    const url =
      `${TMDB_API}/search/multi?api_key=${encodeURIComponent(key)}` +
      `&language=fr-FR&query=${encodeURIComponent(query)}&page=1&include_adult=false`;
    const fetchPromise: Promise<TmdbAttachment[]> = fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const results = (data?.results ?? []).filter(
          (r: { media_type?: string; poster_path?: string | null }) =>
            (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path,
        );
        return results.slice(0, limit).map(
          (r: {
            media_type: 'movie' | 'tv';
            id: number;
            title?: string;
            name?: string;
            poster_path: string;
            release_date?: string;
            first_air_date?: string;
          }) => {
            const title = r.media_type === 'movie' ? r.title : r.name;
            const date = r.media_type === 'movie' ? r.release_date : r.first_air_date;
            return {
              tag: query,
              mediaType: r.media_type,
              tmdbId: r.id,
              title: title || query,
              posterUrl: `${POSTER_BASE}${r.poster_path}`,
              url: `https://www.themoviedb.org/${r.media_type}/${r.id}`,
              ...(date ? { year: String(date).slice(0, 4) } : {}),
            };
          },
        );
      })
      .catch(() => []);
    const timeout = new Promise<TmdbAttachment[]>((resolve) =>
      setTimeout(() => resolve([]), TMDB_TIMEOUT_MS),
    );
    return Promise.race([fetchPromise, timeout]);
  }

  /** Premier film ou série correspondant à la recherche, avec une jaquette. */
  async searchFirst(query: string): Promise<TmdbAttachment | null> {
    const [first] = await this.search(query, 1);
    return first ?? null;
  }

  /**
   * Suggestions pour la liste déroulante des #tags (et des favoris) :
   * films / séries dont le titre — ou un mot du titre — commence par la
   * frappe (insensible à la casse et aux accents). Ex. #he → Heat ;
   * #sei → Le Seigneur des anneaux (mot « Seigneur »). Seuls les titres
   * convertibles en #tag (commençant par une lettre) sont proposés.
   * `mediaType` restreint aux films ou aux séries (favoris du profil).
   */
  async searchSuggestions(
    query: string,
    mediaType?: 'movie' | 'tv',
  ): Promise<TmdbAttachment[]> {
    if (query.length < MIN_SUGGESTION_QUERY) return [];
    const results = await this.search(query, mediaType ? 12 : 8);
    const q = normalize(query);
    return results
      .filter((a) => !mediaType || a.mediaType === mediaType)
      .filter((a) => {
        const words = normalize(a.title)
          .split(/[^a-z0-9]+/)
          .filter(Boolean);
        return words.some((w) => w.startsWith(q));
      })
      .filter((a) => /^[A-Za-zÀ-ÿ]/.test(this.toTag(a.title)))
      .slice(0, MAX_SUGGESTIONS);
  }

  /** Jaquette TMDB → favori du profil (sans le #tag). */
  toFavorite(a: TmdbAttachment): FavoriteMedia {
    return {
      mediaType: a.mediaType,
      tmdbId: a.tmdbId,
      title: a.title,
      posterUrl: a.posterUrl,
      url: a.url,
      ...(a.year ? { year: a.year } : {}),
    };
  }

  /**
   * Résout tous les #tags d'un message (jaquettes trouvées uniquement).
   * Un #tag choisi dans la liste déroulante (`chosen`) garde sa jaquette
   * exacte, sans nouvelle recherche TMDB pour celui-là.
   */
  async resolveHashtags(text: string, chosen: TmdbAttachment[] = []): Promise<TmdbAttachment[]> {
    const tags = this.extractHashtags(text);
    if (tags.length === 0) return [];
    const chosenByTag = new Map(chosen.map((a) => [a.tag.toLowerCase(), a]));
    const found = await Promise.all(
      tags.map((tag) => chosenByTag.get(tag.toLowerCase()) ?? this.searchFirst(tag)),
    );
    return found.filter((a): a is TmdbAttachment => a !== null);
  }
}
