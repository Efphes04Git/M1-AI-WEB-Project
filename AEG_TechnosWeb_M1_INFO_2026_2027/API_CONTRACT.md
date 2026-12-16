# Contrat HTTP - TP1

Base : `/api`. Sauf inscription et connexion, envoyer `Authorization: Bearer <token>`.

Le contrat HTTP ne dépend pas du choix de persistance : le backend fourni utilise Mongoose et MongoDB. MongoDB conserve les utilisateurs et métadonnées ; les octets des fichiers audio et des images de couverture restent sur le disque du serveur.

| Méthode | Route | Requête | Réponse principale |
|---|---|---|---|
| GET | `/health` | - | `{ "status": "ok" }` |
| POST | `/auth/register` | `{name,email,password}` | `201 {token,user}` |
| POST | `/auth/login` | `{email,password}` | `200 {token,user}` |
| GET | `/users/me` | JWT | `200 User` |
| PUT | `/users/me` | `{name}` + JWT | `200 User` |
| GET | `/tracks?page=1&limit=5` | JWT | `Page<Track>` |
| POST | `/tracks` | multipart : `audio`, `title`, `cover` facultatif | `201 Track` |
| PUT | `/tracks/:id/audio` | multipart : `audio` + JWT | `200 Track` (audio remplacé, titre et couverture conservés) |
| GET | `/tracks/:id/audio` | JWT | flux audio |
| GET | `/tracks/:id/cover` | JWT | image de couverture |
| DELETE | `/tracks/:id` | JWT | `204` (bonus) |

`Page<Track>` contient `items`, `page`, `limit`, `total` et `pages`.

`Track` contient `id`, `title`, `originalName`, `mimeType`, `size`, `createdAt` et `cover`. `cover` vaut `null` si la piste n’a pas de couverture ; sinon il contient `{ originalName, mimeType }`. Le nom de stockage interne n’est jamais renvoyé au client.

Pour `POST /tracks`, `audio` est obligatoire, `title` est facultatif (le nom original du fichier est utilisé par défaut), et `cover` est une image facultative. Les formats audio acceptés sont MP3, WAV, OGG et M4A (25 Mo maximum). Les formats de couverture acceptés sont JPEG, PNG et WebP (5 Mo maximum). L’image doit correspondre à sa signature de fichier.

Pour `PUT /tracks/:id/audio`, `audio` est obligatoire et remplace uniquement le fichier audio de la piste appartenant à l'utilisateur authentifié. Le titre et la couverture existants sont conservés. Les mêmes formats audio et la limite de 25 Mo s'appliquent ; une piste inconnue ou appartenant à un autre utilisateur renvoie `404`.

`GET /tracks/:id/cover` renvoie les octets avec le type MIME de l’image. Les endpoints audio et couverture vérifient le JWT et la propriété de la piste ; une ressource absente ou appartenant à un autre utilisateur renvoie `404`.

Erreurs courantes : `400` validation ou format de fichier non accepté, `401` authentification, `404` ressource absente/non autorisée, `409` email déjà utilisé, `413` fichier trop volumineux.
