# M1-AI-WEB-Project — Mixage audio avec MediaPipe

Application web **d’édition audio pilotée par gestes des mains** grâce à **MediaPipe** (Angular 22, Web Audio API, shaders WebGL, Node.js/Express et MongoDB).

## Fonctionnalités principales

- **Bibliothèque audio** : import (glisser-déposer), lecture, gestion des pistes et mode bilingue **FR / EN**.
- **Éditeur audio classique (`/editor`)** : forme d’onde interactive, gain global et par sélection, fondus (*Fade In / Fade Out*), distorsion Rock, historique *Undo / Redo / Revert All* et export WAV.
- **Studio gestuel MediaPipe (`/editor/gestures`)** : contrôle temps réel via la webcam avec shader WebGL audio-réactif :
  - `✊` **Poing** : Play / Pause
  - `🤏🤏` **Double pinch** : Sélection / Désélection d’une zone
  - `🤏↕` **Pinch vertical** : Volume (±dB)
  - `☝️→` / `☝️←` **Index** : Fade In / Fade Out
  - `✌️↔` **Deux doigts** : Scrubbing sur la timeline
  - `🤘` **Cornes Rock** : Distorsion Rock + effet flammes WebGL
  - `👎` / `👍` / `👎👎 (1 s)` : Undo / Redo / Tout réinitialiser

---

## Lancer le projet en local

### Prérequis
- **Node.js** `>= 22.22.3`
- **MongoDB** (en local sur `127.0.0.1:27017` ou via un cluster gratuit **MongoDB Atlas**)

### 1. Lancer le backend (API Express)
```bash
cd AEG_TechnosWeb_M1_INFO_2026_2027/backend
cp .env.example .env
# Renseigner MONGODB_URI et JWT_SECRET dans .env si besoin
npm install
npm start
```
L’API démarre sur `http://localhost:3000/api/health`.

### 2. Lancer le frontend (Angular + MediaPipe)
Dans un second terminal :
```bash
cd AEG_TechnosWeb_M1_INFO_2026_2027/frontend-starter
npm install
npm start
```
Ouvre ensuite **`http://localhost:4200/`** dans ton navigateur.

*(Compte de démonstration créé automatiquement au démarrage : `demo@example.com` / `Demo1234!`)*

---

## Lancer les tests
```bash
# Backend
cd AEG_TechnosWeb_M1_INFO_2026_2027/backend && npm test

# Frontend Angular
cd AEG_TechnosWeb_M1_INFO_2026_2027/frontend-starter && npm test
```

*(Note : le dossier `mediapipe-motion-test/` contient le prototype isolé de détection gestuelle, lançable indépendamment avec `npm install && npm run dev`.)*
