# 🌳 PenseMieux

> Structurez vos pensées, posez des couches de recul, visualisez votre forêt de réflexion.

## Présentation
- **Nom** : PenseMieux
- **But** : Aider à structurer ses pensées et à prendre du recul, en construisant une **arborescence de pensée** visualisable.
- **Principe** : On écrit des **blocs de pensée**, puis on leur ajoute des **couches** (sur tout le bloc ou sur une portion surlignée). Chaque couche fait **émerger une nouvelle branche** dans l'arbre.

### Les 4 types de couches (code couleur)
| Couche | Couleur | Sens |
|--------|---------|------|
| 🔵 **Explication** | bleu | Détailler, clarifier |
| 🟣 **Prise de recul** | violet | Hauteur, méta-regard |
| 🟠 **Nuance** | orange | Tempérer, ramifier |
| 🟢 **Contexte** | vert | Ancrer dans une situation |

### Structure mentale
- **Forêt** = l'ensemble de vos arbres
- **Arbre** = un sujet unique (ex : « Faut-il quitter mon job ? »)
- **Branche** = une réflexion qui émerge d'un bloc via une couche
- **Bloc** = une unité de pensée, versionnée et datée

## Fonctionnalités complétées ✅
- Création de compte / connexion (email + mot de passe, hashage PBKDF2, sessions par cookie)
- Forêt : créer / renommer / supprimer des arbres
- Blocs de pensée racine
- **Couches** sur l'ensemble d'un bloc OU sur une portion de texte surlignée (ancrage)
- **Vue arbre 2D interactive** (zoom, pan, recentrage) avec code couleur par type de couche
- Modification de bloc → **nouvelle version datée** automatiquement
- **Historique** complet de chaque bloc, accessible depuis le bloc
- Suppression de bloc (cascade sur les couches enfants)
- **Mobile first** (sheets, FAB, gestes tactiles, sélection de texte au doigt)
- Persistance **Cloudflare D1**

## Points d'entrée (API)
| Méthode | Route | Description |
|---------|-------|-------------|
| POST | `/api/auth/signup` | Créer un compte `{email, password, displayName?}` |
| POST | `/api/auth/login` | Connexion `{email, password}` |
| POST | `/api/auth/logout` | Déconnexion |
| GET | `/api/auth/me` | Utilisateur courant |
| GET | `/api/trees` | Liste des arbres |
| POST | `/api/trees` | Créer un arbre `{title, description?}` |
| GET | `/api/trees/:id` | Arbre + tous ses blocs |
| PUT | `/api/trees/:id` | Renommer un arbre |
| DELETE | `/api/trees/:id` | Supprimer un arbre |
| POST | `/api/trees/:id/blocks` | Créer un bloc racine `{content}` |
| POST | `/api/blocks/:id/layers` | Ajouter une couche `{layerType, content, anchorStart?, anchorEnd?, anchorQuote?}` |
| PUT | `/api/blocks/:id` | Modifier un bloc `{content}` (crée une version) |
| DELETE | `/api/blocks/:id` | Supprimer un bloc |
| GET | `/api/blocks/:id/versions` | Historique d'un bloc |

## Modèle de données (Cloudflare D1 / SQLite)
- **users** : `id, email, password_hash, password_salt, display_name, created_at`
- **sessions** : `token, user_id, expires_at`
- **trees** : `id, user_id, title, description, created_at, updated_at`
- **blocks** : `id, tree_id, parent_id, layer_type, content, anchor_start, anchor_end, anchor_quote, created_at, updated_at`
- **block_versions** : `id, block_id, content, created_at`

## Guide utilisateur
1. Créez un compte.
2. Plantez un **arbre** (un sujet).
3. Touchez **+** pour écrire une **pensée racine**.
4. Touchez un bloc → **Ajouter une couche** : choisissez le type, surlignez éventuellement une portion du texte, écrivez votre apport.
5. Naviguez dans l'arbre 2D (pincer pour zoomer, glisser pour déplacer, bouton cible pour recentrer).
6. **Modifier** un bloc garde l'ancienne version dans son **Historique**.

## Déploiement Cloudflare Pages (connecté à GitHub)

> ⚠️ **Important** : avant la première mise en ligne, créer la base D1 et l'attacher.

### 1. Créer la base D1 (une seule fois, en local sur votre machine)
```bash
npx wrangler d1 create pensemieux-production
```
Copiez le `database_id` retourné dans **`wrangler.jsonc`** (champ `database_id`).

### 2. Appliquer les migrations en production
```bash
npx wrangler d1 migrations apply pensemieux-production
```

### 3. Connecter le repo GitHub à Cloudflare Pages
Dans le dashboard Cloudflare Pages :
- **Build command** : `npm run build`
- **Build output directory** : `dist`
- **Liaison D1** : binding `DB` → base `pensemieux-production`

À chaque `git push`, Cloudflare rebuild et redéploie automatiquement.

## Développement local (sandbox)
```bash
npm run db:migrate:local   # initialise la DB locale
npm run build
pm2 start ecosystem.config.cjs
# → http://localhost:3000
```

## Pas encore implémenté / pistes
- Déplacer/réorganiser des branches (drag & drop entre parents)
- Export d'un arbre (Markdown / image PNG)
- Recherche plein texte dans la forêt
- Partage en lecture seule d'un arbre
- Restaurer une ancienne version d'un bloc en un clic
- Mode clair / thème personnalisable

## Stack technique
- **Backend** : Hono (Cloudflare Pages Functions)
- **Frontend** : Vanilla JS + D3.js (arbre 2D), CSS mobile-first
- **DB** : Cloudflare D1 (SQLite)
- **Auth** : PBKDF2 (Web Crypto) + sessions cookie HttpOnly
- **Déploiement** : Cloudflare Pages

---
**Statut** : ✅ V1 fonctionnelle — Dernière mise à jour : 2026-06-25
