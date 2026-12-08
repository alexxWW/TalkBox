/**
 * Couleurs aléatoires des utilisateurs TalkBox.
 *
 * Chaque utilisateur reçoit une couleur à l'inscription, stockée dans son
 * profil Firestore (`users.color`). La couleur est stable : elle ne change
 * jamais pour un même utilisateur. Elle sert de fond aux avatars « initiales »
 * et de couleur au pseudo dans les messages et la liste des membres.
 *
 * Palette cinéma, lisible sur fond sombre (#0b0b10 / #17171f) : on évite les
 * couleurs trop claires (jaune pâle, blanc, gris clair).
 * Chaque couleur a une couleur de texte associée pour les initiales.
 */
export interface UserColor {
  /** Couleur principale (fond des initiales, couleur du pseudo). */
  bg: string;
  /** Couleur du texte sur le fond `bg` (initiales). */
  fg: string;
}

export const USER_COLORS: UserColor[] = [
  { bg: '#e50914', fg: '#ffffff' }, // rouge projecteur
  { bg: '#f5c518', fg: '#111111' }, // or
  { bg: '#38bdf8', fg: '#082f49' }, // bleu
  { bg: '#22c55e', fg: '#052e16' }, // vert
  { bg: '#a78bfa', fg: '#2e1065' }, // violet
  { bg: '#fb923c', fg: '#431407' }, // orange
  { bg: '#f472b6', fg: '#500724' }, // rose
  { bg: '#2dd4bf', fg: '#042f2e' }, // turquoise
];

/** Tire une couleur au hasard dans la palette (inscription). */
export function randomUserColor(): string {
  return USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)].bg;
}

/** Retrouve l'entrée de palette d'une couleur, ou la première par défaut. */
export function colorEntry(bg: string | undefined | null): UserColor {
  return USER_COLORS.find((c) => c.bg === bg) ?? USER_COLORS[0];
}

/** Couleur de texte des initiales sur un fond `bg`. */
export function initialsTextColor(bg: string | undefined | null): string {
  return colorEntry(bg).fg;
}

/**
 * Couleur stable de secours pour un profil sans couleur (anciens comptes) :
 * dérivée du `id` (uid ou pseudo), donc identique à chaque rendu.
 * La couleur définitive est ensuite enregistrée dans Firestore à la connexion.
 */
export function stableColorFor(id: string | undefined | null): string {
  const key = id ?? '';
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return USER_COLORS[hash % USER_COLORS.length].bg;
}

/** Couleur à afficher pour un utilisateur : sa couleur, sinon le secours stable. */
export function displayColor(profile: { color?: string; uid?: string; pseudo?: string }): string {
  return profile.color || stableColorFor(profile.uid || profile.pseudo);
}
