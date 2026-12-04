# Béranger Épargne

Registre financier multi-secteurs : suivi des entrées et sorties, rémunérations transférées vers le secteur Personnel, journal d'activité quotidien, prévisions mensuelles, résultats par secteur et suggestions calculées à partir de vos données.

C'est une application web statique (HTML/CSS/JS, aucune dépendance à installer, aucun serveur applicatif). Les données restent dans le navigateur (`localStorage`) sauf si l'utilisateur choisit de se connecter avec Google pour synchroniser les opérations via Firebase. C'est aussi une PWA (Progressive Web App) : installable, avec un service worker pour fonctionner hors ligne.

## Développement local

Aucune installation requise. Ouvrez `index.html` directement dans un navigateur, ou servez le dossier avec n'importe quel serveur statique, par exemple :

```bash
npx serve .
```

## Déploiement sur GitHub Pages

1. Poussez ce dépôt sur GitHub (branche `main`).
2. Dans les réglages du dépôt → **Pages**, source = branche `main`, dossier `/ (root)`.
3. Le site est publié à `https://<utilisateur>.github.io/<nom-du-depot>/`.

Le fichier `manifest.webmanifest` utilise des chemins relatifs, donc ça fonctionne aussi bien à la racine d'un domaine que sous un sous-dossier GitHub Pages.

## Empaqueter pour le Play Store (Android)

L'application est une PWA, donc elle peut être empaquetée en application Android via une **Trusted Web Activity (TWA)** sans réécrire le code. Le plus simple est [PWABuilder](https://www.pwabuilder.com/) :

1. Déployez d'abord le site (étape précédente) pour avoir une URL publique en HTTPS.
2. Sur pwabuilder.com, collez l'URL du site déployé → l'outil lit `manifest.webmanifest` et vérifie le service worker.
3. Choisissez le paquet **Android** → il génère un projet TWA et un fichier `.aab` (Android App Bundle) signé ou à signer.
4. Notez le nom de paquet suggéré (ex. `com.berangerepargne.app`) et conservez précieusement la clé de signature générée : elle est nécessaire pour toute mise à jour future de l'application.
5. PWABuilder vous donnera aussi un fichier `assetlinks.json` à publier sur le site (dans `.well-known/assetlinks.json`) pour que l'app Android s'ouvre sans barre d'adresse Chrome — à ajouter au dépôt une fois généré.

### Ce qu'il reste à faire manuellement (compte Google, pas automatisable)

- Créer un compte **Google Play Console** (frais unique d'environ 25 $ US) — ce compte et ce paiement doivent être faits directement par vous.
- Compléter la fiche de l'application : captures d'écran, description, catégorie (Finances), classification de contenu.
- Renseigner le formulaire **Sécurité des données** : comme l'application ne collecte ni ne transmet aucune donnée, la réponse est « aucune donnée collectée ».
- Fournir un lien vers une politique de confidentialité publique — `privacy.html` dans ce dépôt est prêt à être publié tel quel (complétez la date et le courriel de contact avant publication).
- Téléverser le `.aab` généré par PWABuilder et soumettre pour révision.

## Données et sauvegarde

Les secteurs, activités et prévisions sont stockés localement dans le navigateur. Les opérations sont également stockées localement et peuvent être synchronisées avec Firestore après connexion avec Google. Utilisez **Exporter** régulièrement pour créer une sauvegarde JSON complète (opérations, secteurs, activités et prévisions). **Importer** fusionne cette sauvegarde avec les données existantes; les anciennes sauvegardes contenant seulement une liste d'opérations restent prises en charge.

Le secteur **Personnel** est créé automatiquement et ne peut pas être supprimé. Pour enregistrer un transfert de rémunération, choisissez la sortie **Rémunération (vers perso)** dans un autre secteur : l'entrée correspondante **Rémunération (depuis business)** est ajoutée automatiquement à Personnel.
