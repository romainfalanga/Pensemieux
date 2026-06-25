-- PenseMieux — Schéma initial
-- Forêt > Arbres > Blocs (avec couches) > Versions

-- Utilisateurs
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  display_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sessions (auth par cookie)
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Arbres de réflexion (un arbre = un sujet)
CREATE TABLE IF NOT EXISTS trees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Blocs de pensée
-- layer_type: NULL pour le bloc racine (tronc), sinon le type de couche
--   ('explication' | 'recul' | 'nuance' | 'contexte')
-- parent_id: le bloc parent dont ce bloc est une couche (NULL si racine de l'arbre)
-- anchor_start / anchor_end: position de la portion de texte du parent concernée
--   par cette couche. NULL/NULL = couche sur l'ensemble du bloc parent.
-- anchor_quote: copie du texte ancré (pour robustesse d'affichage)
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tree_id INTEGER NOT NULL,
  parent_id INTEGER,
  layer_type TEXT,
  content TEXT NOT NULL DEFAULT '',
  anchor_start INTEGER,
  anchor_end INTEGER,
  anchor_quote TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tree_id) REFERENCES trees(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES blocks(id) ON DELETE CASCADE
);

-- Historique des versions de chaque bloc
-- Une nouvelle ligne est créée à chaque modification du contenu d'un bloc.
CREATE TABLE IF NOT EXISTS block_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (block_id) REFERENCES blocks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_trees_user ON trees(user_id);
CREATE INDEX IF NOT EXISTS idx_blocks_tree ON blocks(tree_id);
CREATE INDEX IF NOT EXISTS idx_blocks_parent ON blocks(parent_id);
CREATE INDEX IF NOT EXISTS idx_versions_block ON block_versions(block_id);
