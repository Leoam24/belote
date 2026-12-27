# Belote — Compteur de points (PWA iPhone)

Application web mobile (PWA) conçue pour compter facilement les points à la **Belote classique** sur iPhone, entre proches, sans compte et 100 % hors-ligne.

## Fonctionnalités
- **Comptage rapide des mènes** : saisie des points d'une seule équipe (l'autre est calculée automatiquement sur 162), boutons rapides **Dedans**, **Capot** (252 ou 250) et **Belote-Rebelote (+20 imprenable)**.
- **Gestion automatique du Litige** : les points en suspens sont conservés et attribués au gagnant de la mène suivante.
- **Aide au comptage des cartes** : calculette rapide par carte (Valet d'atout 20, 9 d'atout 14, As 11, 10, Roi 4, Dame 3, Valet 2, Dix de der +10).
- **Suivi du donneur** : renseigne les 4 prénoms au lancement d'une partie pour savoir automatiquement à qui est le tour de distribuer.
- **Historique & Statistiques** : toutes les parties archivées, détail mène par mène, classement des équipes, taux de réussite des contrats, Capots, Belotes et atouts favoris.
- **Partage & Sauvegarde** : partage du récap via WhatsApp / Messages (`navigator.share`) et export/import JSON pour transférer ses données.

## Tester en local (Mac + iPhone sur le même Wi-Fi)
```bash
python3 -m http.server 8080
```
- Sur Mac : ouvre `http://localhost:8080`
- Sur iPhone (même Wi-Fi) : ouvre `http://<IP-de-ton-Mac>:8080`

# Lien accessible par tous
https://beloteo4c.netlify.app
