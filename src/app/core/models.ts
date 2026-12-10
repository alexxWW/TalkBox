import { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid?: string;
  pseudo: string;
  email: string;
  /** Photo d'avatar compressée (data URL JPEG 256 px max), ou '' si aucune. */
  avatar: string;
  /** Couleur aléatoire de l'utilisateur (palette user-color.ts), stable. */
  color: string;
  /** Âge de l'utilisateur, en années (13–120), facultatif : null si non renseigné. */
  age?: number | null;
  /** 5 films préférés au maximum, choisis dans le profil. */
  favoriteMovies?: FavoriteMedia[];
  /** 5 séries préférées au maximum, choisies dans le profil. */
  favoriteSeries?: FavoriteMedia[];
  createdAt?: Timestamp | null;
  lastSeen?: Timestamp | null;
}

/** Film / série préféré(e) d'un utilisateur (choisi dans son profil). */
export interface FavoriteMedia {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterUrl: string;
  /** Page TMDB du film / de la série (ouverte au clic sur la jaquette). */
  url: string;
  /** Année de sortie (films) ou de première diffusion (séries). */
  year?: string;
}

/** Jaquette TMDB jointe à un message (résolue à l'envoi depuis un #tag). */
export interface TmdbAttachment {
  /** Le #tag d'origine, sans le # (ex. « Heat »). */
  tag: string;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterUrl: string;
  /** Page TMDB du film / de la série (ouverte au clic sur la jaquette). */
  url: string;
  /** Année de sortie (films) ou de première diffusion (séries), pour distinguer les homonymes. */
  year?: string;
}

/** GIF Giphy joint à un message (choisi dans le sélecteur GIF). */
export interface GifAttachment {
  /** Identifiant Giphy du GIF. */
  giphyId: string;
  /** Titre du GIF (pour l'accessibilité). */
  title: string;
  /** URL du GIF en largeur fixe ~200 px : vignette du sélecteur. */
  url: string;
  /**
   * URL du GIF en plus grand format (affichage dans le tchat).
   * Absente sur les messages envoyés avant son ajout : l'affichage
   * retombe alors sur `url`.
   */
  displayUrl?: string;
  /**
   * Dimensions (px) du grand format, fournies par Giphy. Elles
   * permettent de réserver la hauteur du GIF avant son chargement,
   * pour que le fil ne saute pas quand l'image arrive. Absentes sur
   * les messages envoyés avant leur ajout.
   */
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id?: string;
  authorId: string;
  authorPseudo: string;
  authorAvatar: string;
  /** Couleur de l'auteur (copie de users.color au moment de l'envoi). */
  authorColor?: string;
  text: string;
  /** GIF Giphy joint au message (le texte peut alors être vide). */
  gif?: GifAttachment;
  /** Jaquettes TMDB résolues à l'envoi depuis les #tags du message. */
  tmdb?: TmdbAttachment[];
  /** Salon du message. Voir CHANNELS dans chat.service.ts. */
  channel: string;
  createdAt?: Timestamp | null;
  /** Message affiché en optimiste, en attente de confirmation serveur. */
  pending?: boolean;
}

export interface Channel {
  id: string;
  label: string;
  description: string;
}
