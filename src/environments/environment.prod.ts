// Configuration de production (même projet Firebase « chat-geant »).
export const environment = {
  production: true,
  // Clé API TMDB (v3) : jaquettes des films/séries cités avec #.
  // Vide = recherche désactivée. Voir environment.ts pour le détail.
  tmdbApiKey: '',
  firebase: {
    apiKey: 'AIzaSyD0aXYnS_y5Jr9LnIWmyYC0nVw4NKwsHSM',
    authDomain: 'chat-geant.firebaseapp.com',
    projectId: 'chat-geant',
    storageBucket: 'chat-geant.firebasestorage.app',
    messagingSenderId: '84305731980',
    appId: '1:84305731980:web:a61b7637449c1647f0f6a9',
  },
};
