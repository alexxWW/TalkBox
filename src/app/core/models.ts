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
  createdAt?: Timestamp | null;
  lastSeen?: Timestamp | null;
}

export interface ChatMessage {
  id?: string;
  authorId: string;
  authorPseudo: string;
  authorAvatar: string;
  /** Couleur de l'auteur (copie de users.color au moment de l'envoi). */
  authorColor?: string;
  text: string;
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
