# TalkBox — Le salon cinéma en direct

TalkBox est un chat en direct autour du cinéma : films, séries, sorties et coups de cœur.
Les utilisateurs s'inscrivent (pseudo, e-mail, mot de passe, photo en avatar),
puis discutent en direct dans **La Grande Salle Cinéma**, découpée en salons :

- **Général Cinéma** (`general`)
- **Films** (`films`)
- **Séries** (`series`)
- **Sorties & Actus** (`actus`)
- **Coups de cœur** (`coups-de-coeur`)

Application **Angular 22 avec SSR** (rendu côté serveur, pour le référencement),
branchée sur **Firebase** : Authentication (e-mail / mot de passe) et Cloud Firestore
(projet `chat-geant`, région `europe-west3`, offre gratuite Spark).

> Les mots de passe sont hachés et gérés par Firebase Authentication : ils ne sont
> jamais stockés dans Firestore, ni dans le code. La configuration web Firebase
> dans `src/environments/` est publique par nature (elle identifie le projet côté
> client) et ne donne aucun accès administrateur.

## Architecture

```text
src/
├── index.html                  # Titre + métas SEO (description, Open Graph)
├── styles.scss                 # Thème cinéma : salle obscure, rouge, or
├── environments/
│   ├── environment.ts          # Config Firebase (dev)
│   └── environment.prod.ts     # Config Firebase (prod)
└── app/
    ├── app.ts / app.html       # Coquille : <app-header> + <router-outlet> + pied de page.
    │                           # Aucune logique métier ici : juste le SEO,
    │                           # le démarrage de l'auth et les redirections
    │                           # selon l'état de connexion.
    ├── app.routes.ts           # /auth, /chat (+ redirections)
    ├── app.routes.server.ts    # SSR : / et /auth pré-rendus, /chat rendu serveur
    ├── core/
    │   ├── firebase.ts         # Initialisation Firebase (SDK modulaire v10)
    │   ├── models.ts           # UserProfile, ChatMessage, Channel
    │   └── services/
    │       ├── auth.service.ts     # Inscription / connexion / déconnexion
    │       ├── user.service.ts     # Profils Firestore, avatar, présence
    │       ├── chat.service.ts     # Salons + messages en direct (onSnapshot)
    │       └── seo.service.ts      # Title / Meta / Open Graph
    └── features/
        ├── auth/               # Onglets Inscription / Connexion + avatar
        ├── chat/               # Grande salle : salons, messages, membres
        ├── header/             # En-tête : logo, navigation, avatar cliquable
        │                       # (ouvre le menu profil).
        └── profile/            # Menu profil + mise à jour du profil
            ├── profile.component.*         # Menu déroulant : identité,
            │                               # couleur, avatar, déconnexion
            └── update-profile.component.*  # Formulaire de mise à jour :
                                            # âge (13–120, facultatif) et
                                            # changement d'avatar (écrase
                                            # l'ancien dans users.avatar).
                                            # Un seul endroit pour modifier
                                            # son profil, utilisé par le menu.
```

Données Firestore :

```text
users/{uid}      pseudo, email, avatar (data URL JPEG 256 px), color (couleur aléatoire, stable), age (13–120, facultatif), createdAt, lastSeen
messages/{id}    authorId, authorPseudo, authorAvatar, authorColor, text, channel, createdAt
```

En-tête et profil : le titre texte a été remplacé par le logo `public/logo.svg`
(bulle de discussion rouge + pellicule dorée, aussi utilisé comme favicon SVG,
avec `favicon.ico` en repli). En haut à droite, l'avatar de l'utilisateur
connecté (photo, ou initiales sur sa couleur aléatoire, ou pastille blanche
neutre avec silhouette si aucun profil) ouvre le menu profil : pseudo, e-mail,
couleur, âge (nombre entier 13–120, facultatif, stocké dans `users.age`) et
changement d'avatar, plus déconnexion. Le menu se ferme en cliquant ailleurs
ou avec Échap.

Avatar : la photo est compressée en JPEG 256 px puis stockée dans le champ
Firestore `users.avatar`. Changer d'avatar écrase ce champ avec la nouvelle
data URL : l'ancien avatar est donc supprimé et remplacé, aucune ancienne
copie ne reste. (Si l'avatar passait un jour par Firebase Storage, il faudrait
supprimer l'ancien objet Storage avant d'écrire le nouveau — voir le
commentaire dans `UserService.updateAvatar`.)

Temps réel : les messages et la présence passent par le streaming Firestore (`onSnapshot`, connexion persistante de type WebSocket, sans polling), avec affichage optimiste — un message envoyé apparaît tout de suite chez son auteur, puis est remplacé par sa version serveur dès confirmation.

Couleurs : chaque utilisateur reçoit une couleur aléatoire à l'inscription (palette cinéma lisible sur fond sombre dans `src/app/core/user-color.ts`), stockée dans `users.color` et utilisée pour son avatar « initiales » et son pseudo ; les anciens profils sans couleur en reçoivent une à leur prochaine connexion. Le compteur « ● N en ligne » en haut de la salle compte les profils dont `lastSeen` date de moins de 2 minutes (battements de présence toutes les 30 s), mis à jour en direct via `onSnapshot` sur `users`.

Règles Firestore : voir `firestore.rules` (lecture si connecté, écriture
uniquement sur son propre profil, messages créés avec son propre `authorId`
dans un salon autorisé, aucune modification ni suppression de message).

Tout le code qui touche au navigateur (`window`, `document`, `FileReader`,
`onSnapshot`, `setInterval`) est gardé par `isPlatformBrowser` : le rendu
serveur (SSR) ne l'exécute jamais.

## Prérequis

- Node.js 24 (ou 20+), npm 10+
- Un compte Firebase avec le projet `chat-geant` (Auth e-mail/mot de passe
  activée, Firestore créé, règles de `firestore.rules` publiées)

## Lancer en développement

```bash
npm install
npm start            # ng serve → http://localhost:4200
```

## Build SSR

```bash
npm run build
```

Le build produit `dist/talkbox/browser` (client) et `dist/talkbox/server`
(serveur Express, `server.mjs`).

## Tester le rendu serveur en local

```bash
npm run build
npm run serve:ssr:talkbox   # serveur Node sur http://localhost:4000
curl http://localhost:4000/auth # doit renvoyer le HTML rendu (titre TalkBox)
```

Ne pas laisser le serveur tourner inutilement : `Ctrl+C` pour l'arrêter.

## Déployer

### Règles Firestore

```bash
firebase deploy --only firestore:rules
```

### Hébergement statique (Firebase Hosting)

`firebase.json` pointe déjà vers `dist/talkbox/browser` :

```bash
npm run build
firebase deploy --only hosting
```

Cela sert la version pré-rendue / navigateur. C'est suffisant pour l'app actuelle.

### SSR en production (recommandé pour le référencement)

Firebase Hosting seul ne fait pas tourner le serveur Node. Pour du vrai SSR
en production, utilisez **Firebase App Hosting** ou **Cloud Run** avec le
serveur Express généré (`dist/talkbox/server/server.mjs`, port `PORT`).

> Important (Angular 22) : le serveur SSR refuse toute requête dont l'en-tête
> `Host` n'est pas dans `security.allowedHosts` de `angular.json`
> (actuellement : `localhost`, `127.0.0.1`, `chat-geant.web.app`).
> Ajoutez-y le domaine de production avant de déployer, ou définissez la
> variable d'environnement `NG_ALLOWED_HOSTS` au lancement du serveur
> (ex. `NG_ALLOWED_HOSTS="chat-geant.web.app"`). Ne mettez jamais `*` sans
> un reverse proxy qui valide déjà l'en-tête `Host`.
Exemple Cloud Run (à adapter) :

```bash
# Après avoir conteneurisé le dossier dist/ avec un Dockerfile Node 24 :
gcloud run deploy talkbox --source . --region europe-west1 --allow-unauthenticated
```

## Pousser sur GitHub (dépôt public alexxWW/TalkBox)

Rien n'a été poussé automatiquement. Pour le faire vous-même :

```bash
git add .
git commit -m "TalkBox : chat cinéma Angular SSR + Firebase"
git remote add origin https://github.com/alexxWW/TalkBox.git
git push -u origin main
```

`node_modules/` et `dist/` sont exclus par `.gitignore`. Seule la configuration
web Firebase (publique) est versionnée.
