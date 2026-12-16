import { Injectable, computed, signal } from '@angular/core';

export type AppLanguage = 'en' | 'fr';

const french: Record<string, string> = {
  'The cloud your amp is missing': 'Le cloud qui manque à votre ampli',
  'Main navigation': 'Navigation principale',
  'Choose language': 'Choisir la langue',
  Language: 'Langue',
  'Email': 'E-mail',
  'Enter a valid email address.': 'Saisissez une adresse e-mail valide.',
  'Cover art for': 'Illustration de couverture pour',
  Added: 'Ajouté le',
  'Audio track': 'Piste audio',
  idle: 'inactif',
  initializing: 'initialisation',
  ready: 'prêt',
  active: 'actif',
  error: 'erreur',
  '⏹ Turn camera off': '⏹ Désactiver la caméra',
  '🎥 Activate MediaPipe camera': '🎥 Activer la caméra MediaPipe',
  '🤘 ACTIVE': '🤘 ACTIVÉE',
  OFF: 'DÉSACTIVÉE',
  '⏸ Pause': '⏸ Pause',
  '▶ Play': '▶ Lecture',
  'Resume section': 'Reprendre la section',
  'Play section': 'Lire la section',
  'Play': 'Lire',
  'of': 'sur',
  Profile: 'Profil',
  'Backing tracks': 'Pistes d’accompagnement',
  Logout: 'Déconnexion',
  Login: 'Connexion',
  'Create an account': 'Créer un compte',
  'My library': 'Ma bibliothèque',
  'MY LIBRARY': 'MA BIBLIOTHÈQUE',
  Import: 'Importer',
  Title: 'Titre',
  'Audio file': 'Fichier audio',
  'Cover image (optional)': 'Image de couverture (facultative)',
  'Upload progress': 'Progression du téléversement',
  'Upload progress:': 'Progression du téléversement :',
  'Uploading…': 'Envoi en cours…',
  Upload: 'Envoyer',
  'My tracks': 'Mes pistes',
  'Checking library…': 'Vérification de la bibliothèque…',
  'Open audio editor': 'Ouvrir l’éditeur audio',
  Refresh: 'Actualiser',
  'Filter this page by title': 'Filtrer cette page par titre',
  'Filter tracks on this page by title': 'Filtrer les pistes de cette page par titre',
  'Loading…': 'Chargement…',
  'No tracks on this page match the filter.': 'Aucune piste de cette page ne correspond au filtre.',
  'No tracks.': 'Aucune piste.',
  Previous: 'Précédent',
  Next: 'Suivant',
  Page: 'Page',
  'Now playing:': 'Lecture en cours :',
  Delete: 'Supprimer',
  'Deleting…': 'Suppression…',
  'Upload, find, and listen to your practice tracks.':
    'Importez, retrouvez et écoutez vos morceaux de travail.',
  'Password is required.': 'Le mot de passe est obligatoire.',
  'Password must contain at least 8 characters.': 'Le mot de passe doit contenir au moins 8 caractères.',
  'Name is required and must contain at most 80 characters.':
    'Le nom est obligatoire et ne doit pas dépasser 80 caractères.',
  'Please enter a valid email address and password.':
    'Saisissez une adresse e-mail et un mot de passe valides.',
  'Please complete all fields with valid values.':
    'Veuillez remplir tous les champs avec des valeurs valides.',
  'Unable to log in. Please try again.': 'Connexion impossible. Veuillez réessayer.',
  'Unable to create the account. Please try again.':
    'Impossible de créer le compte. Veuillez réessayer.',
  'Please enter a valid name.': 'Saisissez un nom valide.',
  'Unable to load your profile.': 'Impossible de charger votre profil.',
  'Unable to save your profile.': 'Impossible d’enregistrer votre profil.',
  'Loading profile…': 'Chargement du profil…',
  'Member since': 'Membre depuis',
  'New name': 'Nouveau nom',
  'Saving…': 'Enregistrement…',
  Save: 'Enregistrer',
  'Create account': 'Créer mon compte',
  'Creating account…': 'Création du compte…',
  'Already registered?': 'Déjà inscrit ?',
  Password: 'Mot de passe',
  Name: 'Nom',
  'Signing in…': 'Connexion…',
  'Sign in': 'Se connecter',
  'Audio workspace': 'Espace audio',
  'Audio editor': 'Éditeur audio',
  'Choose a track from your library to begin.':
    'Choisissez un morceau dans votre bibliothèque pour commencer.',
  'Back to my library': 'Retour à ma bibliothèque',
  'Gesture control (MediaPipe)': 'Contrôle gestuel (MediaPipe)',
  'Select an audio file': 'Sélectionnez un fichier audio',
  'Loading your library…': 'Chargement de votre bibliothèque…',
  'No audio files detected. Please add one to your library.':
    'Aucun fichier audio détecté. Veuillez en ajouter un à votre bibliothèque.',
  'Audio file from your library': 'Fichier audio de votre bibliothèque',
  'Choose a track…': 'Choisissez un morceau…',
  'Audio edit history': 'Historique des modifications audio',
  'Revert all changes': 'Annuler toutes les modifications',
  'Undo last change': 'Annuler la dernière modification',
  'Redo last undo': 'Rétablir la dernière annulation',
  'Save Audio': 'Enregistrer l’audio',
  'Selected:': 'Sélectionné :',
  'Loading audio…': 'Chargement de l’audio…',
  Waveform: 'Forme d’onde',
  'Entire track': 'Piste entière',
  'Building waveform…': 'Génération de la forme d’onde…',
  'Audio waveform and playback': 'Forme d’onde et lecture audio',
  'Audio timeline. Click to seek, drag to select a range, or use the arrow keys to seek.':
    'Chronologie audio. Cliquez pour vous déplacer, faites glisser pour sélectionner une zone ou utilisez les flèches du clavier.',
  ' of ': ' sur ',
  'Selected range adjustment:': 'Réglage de la zone sélectionnée :',
  'Fade in': 'Fondu entrant',
  'Fade out': 'Fondu sortant',
  ' · Play section: ': ' · Lire la section : ',
  Pause: 'Pause',
  Stop: 'Arrêter',
  'Rock Distortion:': 'Distorsion Rock :',
  ON: 'ACTIVÉE',
  Instructions: 'Instructions',
  'Audio editor instructions': 'Instructions de l’éditeur audio',
  'Blunt Waveform Instructions': 'Instructions de la forme d’onde principale',
  'Use the Play/Pause and Stop buttons to control audio playback.':
    'Utilisez les boutons Lecture/Pause et Arrêter pour contrôler la lecture audio.',
  'Click Rock Distortion to turn the distortion effect on or off.':
    'Cliquez sur Distorsion Rock pour activer ou désactiver l’effet de distorsion.',
  'Drag the slider next to “Entire track” to adjust the dB level of the whole audio track.':
    'Faites glisser le curseur à côté de « Piste entière » pour régler le niveau en dB de toute la piste.',
  'Left-click and drag across the waveform to select an area.':
    'Faites un clic gauche et glissez sur la forme d’onde pour sélectionner une zone.',
  'Selected Area Instructions': 'Instructions pour la zone sélectionnée',
  'Right-click the selected area to open “Selected range effects,” which includes:':
    'Faites un clic droit sur la zone sélectionnée pour ouvrir « Effets de la zone sélectionnée », qui comprend :',
  'A separate dB slider for the selected area': 'Un curseur dB distinct pour la zone sélectionnée',
  'Click Apply effects to apply the changes to the selected area.':
    'Cliquez sur Appliquer les effets pour appliquer les modifications à la zone sélectionnée.',
  'Click Cancel to close the effects box without applying its changes.':
    'Cliquez sur Annuler pour fermer la fenêtre des effets sans appliquer les modifications.',
  'Changes Buttons': 'Boutons de modification',
  'Revert all changes resets the edits made to the audio.':
    'Annuler toutes les modifications réinitialise les changements apportés à l’audio.',
  'Undo last change reverses the most recent edit.':
    'Annuler la dernière modification annule le changement le plus récent.',
  'Redo last undo reapplies the most recently undone edit.':
    'Rétablir la dernière annulation réapplique le dernier changement annulé.',
  'Save Audio Waveform': 'Instructions d’enregistrement audio',
  'These instructions are also available in the Save Audio panel.':
    'Ces instructions sont également disponibles dans le panneau Enregistrer l’audio.',
  'Click Save Audio to finish editing and choose how to save the audio.':
    'Cliquez sur Enregistrer l’audio pour terminer les modifications et choisir le mode d’enregistrement.',
  'Choose one of the two save options:': 'Choisissez l’une des deux options d’enregistrement :',
  'Replace the selected track’s original audio to replace its audio while keeping its title and cover.':
    'Remplacer l’audio original de la piste sélectionnée pour remplacer son audio tout en conservant son titre et sa couverture.',
  'Save as a separate audio file to create a new library track for the edited audio.':
    'Enregistrer dans un fichier audio séparé pour créer une nouvelle piste dans la bibliothèque.',
  'Close the panel by clicking outside it, clicking the X at the top, or clicking Cancel.':
    'Fermez le panneau en cliquant à l’extérieur, sur le X en haut ou sur Annuler.',
  'Selected range audio effects': 'Effets audio de la zone sélectionnée',
  'Selected range effects': 'Effets de la zone sélectionnée',
  'Drag to move': 'Faire glisser pour déplacer',
  'Gain:': 'Gain :',
  'Fade in across selected range': 'Fondu entrant sur la zone sélectionnée',
  'Fade out across selected range': 'Fondu sortant sur la zone sélectionnée',
  'Apply effects': 'Appliquer les effets',
  Cancel: 'Annuler',
  'Save edited audio': 'Enregistrer l’audio modifié',
  'Close save dialog': 'Fermer la fenêtre d’enregistrement',
  'Save Audio instructions': 'Instructions d’enregistrement audio',
  'Choose whether to replace the selected audio or save a separate file.':
    'Choisissez de remplacer l’audio sélectionné ou d’enregistrer un fichier séparé.',
  'Replacing keeps the selected track’s title and cover. A separate file is added to your library with its own name and optional cover.':
    'Le remplacement conserve le titre et la couverture de la piste sélectionnée. Un fichier séparé est ajouté à votre bibliothèque avec son propre nom et une couverture facultative.',
  'Close this panel by clicking outside it, clicking the X above, or clicking Cancel.':
    'Fermez ce panneau en cliquant à l’extérieur, sur le X ci-dessus ou sur Annuler.',
  'Where should the edited audio be saved?': 'Où souhaitez-vous enregistrer l’audio modifié ?',
  'Replace the selected track’s original audio': 'Remplacer l’audio original de la piste sélectionnée',
  'Save as a separate audio file': 'Enregistrer dans un fichier audio séparé',
  'This replaces the selected track’s audio. Its title and cover image will stay the same.':
    'Cela remplace l’audio de la piste sélectionnée. Son titre et sa couverture resteront inchangés.',
  'Name for the new audio file': 'Nom du nouveau fichier audio',
  'New audio file successfully created': 'Nouveau fichier audio créé avec succès',
  'Editted audio successfully saved on the original file':
    'Audio modifié enregistré avec succès dans le fichier original',
  'Load an audio track before saving edits.': 'Chargez une piste audio avant d’enregistrer les modifications.',
  'Enter a name for the new audio file.': 'Saisissez un nom pour le nouveau fichier audio.',
  'Could not replace the original audio file.': 'Impossible de remplacer le fichier audio original.',
  'Could not create the new audio file.': 'Impossible de créer le nouveau fichier audio.',
  'Could not render the edited audio as WAV.': 'Impossible de générer le fichier WAV modifié.',
  'Unable to play this track in the current browser.':
    'Impossible de lire cette piste dans le navigateur actuel.',
  'The browser could not play this audio file.':
    'Le navigateur n’a pas pu lire ce fichier audio.',
  'The audio loaded, but its waveform could not be generated by this browser.':
    'L’audio a été chargé, mais ce navigateur n’a pas pu générer sa forme d’onde.',
  'The selected audio is not ready to export.': 'L’audio sélectionné n’est pas prêt à être exporté.',
  'This browser does not support rendering edited audio.':
    'Ce navigateur ne prend pas en charge le rendu de l’audio modifié.',
  '(edited)': '(modifié)',
  Dismiss: 'Fermer',
  'Unable to check your audio library. Please try again.':
    'Impossible de vérifier votre bibliothèque audio. Veuillez réessayer.',
  'Size unavailable': 'Taille indisponible',
  'Date unavailable': 'Date indisponible',
  'Choose an MP3, WAV, OGG, or M4A audio file.':
    'Choisissez un fichier audio MP3, WAV, OGG ou M4A.',
  'The audio file must be 25 MB or smaller.': 'Le fichier audio doit faire 25 Mo maximum.',
  'Choose a JPEG, PNG, or WebP cover image.':
    'Choisissez une image de couverture JPEG, PNG ou WebP.',
  'The cover image must be 5 MB or smaller.': 'L’image de couverture doit faire 5 Mo maximum.',
  'Choose an audio file before uploading.': 'Choisissez un fichier audio avant de l’envoyer.',
  'The server returned an empty upload response.': 'Le serveur a renvoyé une réponse d’envoi vide.',
  'Track uploaded successfully.': 'Piste envoyée avec succès.',
  'Upload failed. Please check the file and try again.':
    'Échec de l’envoi. Vérifiez le fichier et réessayez.',
  'Delete "{title}"? This cannot be undone.': 'Supprimer « {title} » ? Cette action est irréversible.',
  '"{title}" was deleted.': '« {title} » a été supprimé.',
  'This track is no longer available or is not owned by your account. The library has been refreshed.':
    'Cette piste n’est plus disponible ou ne vous appartient pas. La bibliothèque a été actualisée.',
  'Unable to delete this track. Please try again.': 'Impossible de supprimer cette piste. Veuillez réessayer.',
  'This track could not be loaded for playback.': 'Impossible de charger cette piste pour la lecture.',
  'The audio could not be played. Try selecting the track again.':
    'Impossible de lire l’audio. Essayez de sélectionner à nouveau la piste.',
  'Gesture studio': 'Studio gestuel',
  'Gesture-controlled audio editor': 'Éditeur audio contrôlé par gestes',
  'Control playback, volume, selection, fades, and Rock distortion with your hands.':
    'Contrôlez la lecture, le volume, la sélection, les fondus et la distorsion Rock avec vos mains.',
  'Classic editor': 'Éditeur classique',
  'Turn camera off': 'Désactiver la caméra',
  'Activate MediaPipe camera': 'Activer la caméra MediaPipe',
  'Select a track…': 'Choisissez une piste…',
  Click: 'Cliquez sur',
  'to control audio with gestures.': 'pour contrôler l’audio par gestes.',
  'Master volume': 'Volume principal',
  'Rock distortion': 'Distorsion Rock',
  Position: 'Position',
  'Loading track and waveform…': 'Chargement de la piste et de la forme d’onde…',
  'Audio waveform': 'Forme d’onde audio',
  'Selection:': 'Sélection :',
  Undo: 'Annuler',
  Redo: 'Rétablir',
  'Revert all': 'Tout réinitialiser',
  'MediaPipe gesture guide': 'Guide des gestes MediaPipe',
  'Gesture guide': 'Guide des gestes',
  'Clenched fist': 'Poing fermé',
  'Double pinch': 'Double pincement',
  'Vertical pinch': 'Pincement vertical',
  'Index finger': 'Index',
  'Two fingers': 'Deux doigts',
  'Rock horns': 'Signe des cornes',
  'Thumb down': 'Pouce vers le bas',
  'Thumb up': 'Pouce vers le haut',
  'Two thumbs down (1 s)': 'Deux pouces vers le bas (1 s)',
  'Play / Pause': 'Lecture / Pause',
  'Select / Deselect': 'Sélectionner / Désélectionner',
  'Volume ±dB': 'Volume ±dB',
  'Scrub timeline': 'Parcourir la chronologie',
  'Distortion + Flames': 'Distorsion + flammes',
  'Camera active — hold a gesture for ~0.3 s to trigger':
    'Caméra active — maintenez un geste ~0,3 s pour le déclencher',
  'Unable to load your audio library. Please try again.':
    'Impossible de charger votre bibliothèque audio. Veuillez réessayer.',
  'Unable to load this audio file. Please try again.':
    'Impossible de charger ce fichier audio. Veuillez réessayer.',
  'Unable to load your audio library.': 'Impossible de charger votre bibliothèque audio.',
  'Unable to load the library. Please try again.':
    'Impossible de charger la bibliothèque. Veuillez réessayer.',
  'Unable to load this audio file.': 'Impossible de charger ce fichier audio.',
  'Playback is unavailable in this browser (click once to allow audio).':
    'La lecture est indisponible dans ce navigateur (cliquez une fois pour autoriser l’audio).',
  'Waiting for a gesture…': 'En attente d’un geste…',
  '🤏🤏 Selection:': '🤏🤏 Sélection :',
  '🤏🤏 Selection cleared': '🤏🤏 Sélection effacée',
  '🤏↕ Volume:': '🤏↕ Volume :',
  '☝️→ Fade in applied': '☝️→ Fondu entrant appliqué',
  '☝️← Fade out applied': '☝️← Fondu sortant appliqué',
  '✌️↔ Scrub:': '✌️↔ Parcours :',
  '🤘 ROCK mode — distortion on!': '🤘 Mode ROCK — distorsion activée !',
  '🤘 ROCK mode released': '🤘 Mode ROCK relâché',
  '👎 Undo': '👎 Annuler',
  '👍 Redo': '👍 Rétablir',
  '👎👎 All changes reverted!': '👎👎 Toutes les modifications ont été annulées !',
  '✊ Play': '✊ Lecture',
  'This browser does not support the MediaDevices / getUserMedia API.':
    'L’API MediaDevices / getUserMedia n’est pas prise en charge par ce navigateur.',
  'Camera access was denied or is unavailable.': 'Accès à la caméra refusé ou indisponible.',
  'Permission denied: Please allow access to your camera.':
    'Permission refusée : veuillez autoriser l’accès à votre caméra.',
  'No camera was detected on your device.': 'Aucune caméra détectée sur votre appareil.',
  'The camera is already in use by another application.':
    'La caméra est déjà utilisée par une autre application.',
  'Error loading the video element.': 'Erreur de chargement de l’élément vidéo.',
  'GESTURE STUDIO': 'STUDIO GESTUEL',
  'Calm (recommended)': 'Calme (recommandé)',
  Normal: 'Normal',
  Reactive: 'Réactif',
  '▶ Resume': '▶ Reprendre',
  '⏸ Pause gestures': '⏸ Pause gestes',
  '⏹ Turn off camera': '⏹ Couper caméra',
  '🎥 Enable camera': '🎥 Activer caméra',
  '🎥 Launch MediaPipe': '🎥 Lancer MediaPipe',
  'Enable the camera to enter the experimental studio':
    'Activez la caméra pour entrer dans le studio expérimental',
  '⚪ Camera stopped': '⚪ Caméra arrêtée',
  '⏸ Gestures paused': '⏸ Gestes en pause',
  '🟠 Active gesture': '🟠 Geste actif',
  '⏳ Cooldown': '⏳ Pause anti-rebond',
  '🟢 Ready': '🟢 Prêt',
  '⏸ Gesture recognition paused': '⏸ Reconnaissance gestuelle en pause',
  '🟢 Gesture recognition resumed': '🟢 Reconnaissance gestuelle reprise',
  'Camera active — make a gesture in front of the lens':
    'Caméra active — faites un geste devant l’objectif',
  'Analyzing audio signal…': 'Analyse du signal audio…',
  'ACTIVE ZONE': 'ZONE ACTIVE',
  '↩ Undo': '↩ Annuler',
  '↪ Redo': '↪ Rétablir',
  '⟲ Reset': '⟲ Réinitialiser',
  '✊ Fist': '✊ Poing',
  '🤏🤏 Double Pinch': '🤏🤏 Double Pinch',
  '🤏↕ Pinch ↕': '🤏↕ Pinch ↕',
  '☝️↔ Index': '☝️↔ Index',
  '✌️↔ 2 Fingers': '✌️↔ 2 Doigts',
  '🤘 Rock': '🤘 Rock',
  '👎 Thumb down': '👎 Pouce bas',
  '👍 Thumb up': '👍 Pouce haut',
  '👎👎 2 Thumbs (1 s)': '👎👎 2 Pouces (1 s)',
  Selection: 'Sélection',
  'Fade In / Out': 'Fondu In / Out',
  Scrubbing: 'Scrubbing',
  'Distortion + Fire': 'Distortion + Feu',
  'Revert All': 'Tout annuler',
  'Gesture reactivity': 'Réactivité des gestes',
};

const english: Record<string, string> = {
  'Impossible de charger votre bibliothèque audio.': 'Unable to load your audio library.',
  'Impossible de charger cette piste audio.': 'Unable to load this audio file.',
  'Fichier audio requis': 'Audio file is required.',
  'Format audio non accepté': 'Audio format is not supported.',
  'Le fichier audio dépasse la limite autorisée': 'The audio file exceeds the allowed size.',
  'Piste inconnue': 'Track not found.',
  'Authentification requise': 'Authentication is required.',
  'Jeton invalide ou expiré': 'The token is invalid or expired.',
  'Email déjà utilisé': 'Email is already in use.',
  'Identifiants incorrects': 'Incorrect email or password.',
  'Taille du fichier audio trop importante': 'The audio file is too large.',
  'Fichier audio invalide': 'The audio file is invalid.',
  'Nom, email et mot de passe de 8 caractères requis':
    'Name, email, and a password of at least 8 characters are required.',
  'Utilisateur inconnu': 'User not found.',
  'L’image de couverture ne doit pas dépasser 5 Mo':
    'The cover image must not exceed 5 MB.',
  'Le contenu de l’image ne correspond pas à son format':
    'The image content does not match its format.',
  'Image de couverture introuvable': 'Cover image not found.',
  'Métadonnée supprimée, mais un ou plusieurs fichiers n’ont pas pu être supprimés':
    'The track record was deleted, but one or more files could not be deleted.',
  'Ressource inconnue': 'Resource not found.',
  "L'API MediaDevices / getUserMedia n'est pas supportée par ce navigateur.":
    'This browser does not support the MediaDevices / getUserMedia API.',
  'Accès à la caméra refusé ou indisponible.': 'Camera access was denied or is unavailable.',
  'Permission refusée : Veuillez autoriser l’accès à votre caméra.':
    'Permission denied: Please allow access to your camera.',
  'Aucune caméra détectée sur votre appareil.': 'No camera was detected on your device.',
  'La caméra est déjà utilisée par une autre application.':
    'The camera is already in use by another application.',
  "Erreur de chargement de l'élément vidéo.": 'Error loading the video element.',
};

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly languageState = signal<AppLanguage>(this.readSavedLanguage());
  readonly language = this.languageState.asReadonly();
  readonly locale = computed(() => (this.language() === 'fr' ? 'fr-FR' : 'en-US'));

  translate(text: string): string {
    if (this.language() === 'fr') {
      if (text.startsWith('Camera error (')) {
        return text.replace('Camera error (', 'Erreur caméra (');
      }
      if (text.startsWith('Error playing video stream: ')) {
        return text.replace('Error playing video stream: ', 'Erreur lors de la lecture du flux vidéo : ');
      }
      if (text.startsWith('Erreur caméra (')) {
        return text;
      }
      if (text.startsWith('Erreur lors de la lecture du flux vidéo : ')) {
        return text;
      }
      if (text.startsWith('Erreur lors de la lecture du flux vidéo: ')) {
        return text.replace('Erreur lors de la lecture du flux vidéo: ', 'Erreur lors de la lecture du flux vidéo : ');
      }
      return french[text] ?? text;
    }
    if (text.startsWith('Erreur caméra (')) {
      return text.replace('Erreur caméra (', 'Camera error (');
    }
    if (text.startsWith('Erreur lors de la lecture du flux vidéo : ')) {
      return text.replace('Erreur lors de la lecture du flux vidéo : ', 'Error playing video stream: ');
    }
    if (text.startsWith('Erreur lors de la lecture du flux vidéo: ')) {
      return text.replace('Erreur lors de la lecture du flux vidéo: ', 'Error playing video stream: ');
    }
    return english[text] ?? text;
  }

  setLanguage(language: AppLanguage): void {
    this.languageState.set(language);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('gpc_language', language);
    }
  }

  private readSavedLanguage(): AppLanguage {
    return typeof localStorage !== 'undefined' && localStorage.getItem('gpc_language') === 'fr'
      ? 'fr'
      : 'en';
  }
}
