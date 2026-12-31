# Invitation — Cynthia a 40 ans

Une invitation statique, responsive et festive pour le **samedi 6 mars 2027 à la salle de foot de Hochstatt**.

## Ouvrir le site

Ouvrez simplement `index.html` dans votre navigateur. Aucune installation ou compilation n’est nécessaire.

## Fichiers

- `index.html` : contenu de l’invitation et formulaire.
- `styles.css` : direction artistique, animations et adaptation mobile/ordinateur.
- `script.js` : interactions du formulaire et bouton « Non » joueur.
- `cynthia-40-ans.ics` : événement calendrier à importer sur un téléphone ou un ordinateur.
- `apps-script.gs` : script Google Apps Script à coller dans la feuille pour enregistrer les RSVP.
- `favicon.svg` : icône du site.
- `cynthia-40-ans-video.mp4` : vidéo festive utilisée en fond du hero.
- `cat-worship.gif` : GIF de chat en prière.
- `cake-game.js` : jeu 3D de découpe du gâteau avec Three.js et Cannon.js.
- `vendor/` : bibliothèques 3D et physique utilisées en local par le jeu.

## Formulaire

Le formulaire demande le nom, le **nombre d’adultes (1 par défaut)** puis le **nombre d’enfants (0 par défaut)**. Il envoie ces informations, ainsi que la présence, au Web App Apps Script qui les ajoute au Google Sheet. Le bouton « Non » se déplace à chaque clic (ou activation clavier équivalente) et affiche directement dans son libellé les messages « Vraiment ? », « 🥺 👉👈 » puis « Bon, ok, mais avec excuse vraiment valable ». Après le troisième clic, il revient dans sa case d’origine et devient valide : on peut le sélectionner puis envoyer une réponse « Non ». Les messages du jeu n’apparaissent plus dans une zone séparée sous le formulaire. Le bouton se déplace uniquement dans les limites du formulaire en position `absolute` et n’utilise jamais `position: fixed`.

- **Ajouter la date à l’agenda** ouvre Google Agenda, ce qui fonctionne sur ordinateur et mobile. Le lien **Fichier .ics** télécharge `cynthia-40-ans.ics` pour un import natif, notamment sur téléphone. L’événement est en journée complète avec la mention « samedi soir », aucune heure précise n’ayant été fournie.
- **Suivez le guide** ouvre la recherche du lieu dans Google Maps.
- Le mot **paillettes** dans le texte ouvre directement la vidéo YouTube « C'est quand que tu vas mettre des paillettes dans ma vie Kévin ? » dans un nouvel onglet.
- Le mot **célèbre** ouvre un popup « 40 ans de Cynthia » affichant le GIF `cat-worship.gif` dans son format 16:9.
- Le mot **danse** ouvre la musique de danse sur Spotify dans un nouvel onglet.

## Jeu du gâteau

En bas de la page, le gâteau 3D peut être touché ou coupé en glissant à la souris ou au doigt. L’outil **Couteau** permet de commencer le geste depuis n’importe où sur la zone de jeu ; la direction définit le plan de coupe, et plusieurs traits successifs coupent même sans relâcher le doigt. L’outil **Main** permet d’attraper et de déplacer les morceaux. Les frottements limitent les glissades au repos. Le jeu n’utilise aucun capteur du téléphone et ne demande aucune autorisation de motion ou d’orientation. Le nombre de morceaux n’est pas limité. Le bouton **Recommencer** réinitialise le gâteau.

Le site utilise un thème sombre et des polices système. Les services externes sont Google Maps, Google Agenda, YouTube et le Web App Apps Script. Le Web App doit être déployé avec l’accès **Tout le monde** pour permettre les envois depuis le site.
