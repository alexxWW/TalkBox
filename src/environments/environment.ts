// Configuration Firebase du projet « chat-geant » (projet TalkBox).
// Ces clés sont publiques par nature : elles identifient le projet côté
// client, elles ne donnent aucun accès administrateur. Les mots de passe
// sont gérés par Firebase Authentication, jamais stockés dans Firestore.
export const environment = {
  production: false,
  firebase: {
    apiKey: 'AIzaSyD0aXYnS_y5Jr9LnIWmyYC0nVw4NKwsHSM',
    authDomain: 'chat-geant.firebaseapp.com',
    projectId: 'chat-geant',
    storageBucket: 'chat-geant.firebasestorage.app',
    messagingSenderId: '84305731980',
    appId: '1:84305731980:web:a61b7637449c1647f0f6a9',
  },
};
