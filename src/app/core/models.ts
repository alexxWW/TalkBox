import { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid?: string;
  pseudo: string;
  email: string;
  /** Photo d'avatar compressée (data URL JPEG 256 px max), ou '' si aucune. */
  avatar: string;
  createdAt?: Timestamp | null;
  lastSeen?: Timestamp | null;
}

export interface ChatMessage {
  id?: string;
  authorId: string;
  authorPseudo: string;
  authorAvatar: string;
  text: string;
  /** Salon du message. Voir CHANNELS dans chat.service.ts. */
  channel: string;
  createdAt?: Timestamp | null;
}

export interface Channel {
  id: string;
  label: string;
  description: string;
}
