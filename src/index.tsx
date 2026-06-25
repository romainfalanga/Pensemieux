import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { hashPassword, verifyPassword, generateToken } from './auth'
import { renderApp } from './page'

type Bindings = {
  DB: D1Database
}

type Variables = {
  userId: number
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

app.use('/api/*', cors())

const SESSION_COOKIE = 'pm_session'
const LAYER_TYPES = ['explication', 'recul', 'nuance', 'contexte']

// ---------- Helpers ----------

async function getUserFromSession(c: any): Promise<number | null> {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const row = await c.env.DB.prepare(
    `SELECT user_id, expires_at FROM sessions WHERE token = ?`
  ).bind(token).first()
  if (!row) return null
  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    await c.env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run()
    return null
  }
  return row.user_id as number
}

// Middleware d'auth pour les routes protégées
async function requireAuth(c: any, next: any) {
  const userId = await getUserFromSession(c)
  if (!userId) return c.json({ error: 'Non authentifié' }, 401)
  c.set('userId', userId)
  await next()
}

// Vérifie que l'arbre appartient au user
async function ownTree(c: any, treeId: number): Promise<boolean> {
  const userId = c.get('userId')
  const row = await c.env.DB.prepare(`SELECT id FROM trees WHERE id = ? AND user_id = ?`)
    .bind(treeId, userId).first()
  return !!row
}

// ---------- AUTH ----------

app.post('/api/auth/signup', async (c) => {
  const { email, password, displayName } = await c.req.json().catch(() => ({}))
  if (!email || !password) return c.json({ error: 'Email et mot de passe requis' }, 400)
  if (password.length < 6) return c.json({ error: 'Mot de passe trop court (min. 6 caractères)' }, 400)

  const existing = await c.env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(email.toLowerCase()).first()
  if (existing) return c.json({ error: 'Cet email est déjà utilisé' }, 409)

  const { hash, salt } = await hashPassword(password)
  const res = await c.env.DB.prepare(
    `INSERT INTO users (email, password_hash, password_salt, display_name) VALUES (?, ?, ?, ?)`
  ).bind(email.toLowerCase(), hash, salt, displayName || email.split('@')[0]).run()

  const userId = res.meta.last_row_id as number
  await createSession(c, userId)
  return c.json({ ok: true, user: { id: userId, email: email.toLowerCase(), displayName: displayName || email.split('@')[0] } })
})

app.post('/api/auth/login', async (c) => {
  const { email, password } = await c.req.json().catch(() => ({}))
  if (!email || !password) return c.json({ error: 'Email et mot de passe requis' }, 400)

  const user = await c.env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email.toLowerCase()).first()
  if (!user) return c.json({ error: 'Identifiants incorrects' }, 401)

  const ok = await verifyPassword(password, user.password_hash as string, user.password_salt as string)
  if (!ok) return c.json({ error: 'Identifiants incorrects' }, 401)

  await createSession(c, user.id as number)
  return c.json({ ok: true, user: { id: user.id, email: user.email, displayName: user.display_name } })
})

app.post('/api/auth/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE)
  if (token) await c.env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run()
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true })
})

app.get('/api/auth/me', async (c) => {
  const userId = await getUserFromSession(c)
  if (!userId) return c.json({ user: null })
  const user = await c.env.DB.prepare(`SELECT id, email, display_name FROM users WHERE id = ?`).bind(userId).first()
  if (!user) return c.json({ user: null })
  return c.json({ user: { id: user.id, email: user.email, displayName: user.display_name } })
})

async function createSession(c: any, userId: number) {
  const token = generateToken()
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 jours
  await c.env.DB.prepare(
    `INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`
  ).bind(token, userId, expires.toISOString()).run()
  setCookie(c, SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 30 * 24 * 60 * 60
  })
}

// ---------- TREES (forêt) ----------

app.get('/api/trees', requireAuth, async (c) => {
  const userId = c.get('userId')
  const { results } = await c.env.DB.prepare(
    `SELECT t.*,
      (SELECT COUNT(*) FROM blocks b WHERE b.tree_id = t.id) AS block_count
     FROM trees t WHERE t.user_id = ? ORDER BY t.updated_at DESC`
  ).bind(userId).all()
  return c.json({ trees: results })
})

app.post('/api/trees', requireAuth, async (c) => {
  const userId = c.get('userId')
  const { title, description } = await c.req.json().catch(() => ({}))
  if (!title || !title.trim()) return c.json({ error: 'Titre requis' }, 400)
  const res = await c.env.DB.prepare(
    `INSERT INTO trees (user_id, title, description) VALUES (?, ?, ?)`
  ).bind(userId, title.trim(), description || null).run()
  const tree = await c.env.DB.prepare(`SELECT * FROM trees WHERE id = ?`).bind(res.meta.last_row_id).first()
  return c.json({ tree })
})

app.put('/api/trees/:id', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  if (!(await ownTree(c, id))) return c.json({ error: 'Introuvable' }, 404)
  const { title, description } = await c.req.json().catch(() => ({}))
  await c.env.DB.prepare(
    `UPDATE trees SET title = ?, description = ?, updated_at = datetime('now') WHERE id = ?`
  ).bind(title, description || null, id).run()
  const tree = await c.env.DB.prepare(`SELECT * FROM trees WHERE id = ?`).bind(id).first()
  return c.json({ tree })
})

app.delete('/api/trees/:id', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  if (!(await ownTree(c, id))) return c.json({ error: 'Introuvable' }, 404)
  await c.env.DB.prepare(`DELETE FROM trees WHERE id = ?`).bind(id).run()
  return c.json({ ok: true })
})

// Récupère un arbre complet avec tous ses blocs
app.get('/api/trees/:id', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  if (!(await ownTree(c, id))) return c.json({ error: 'Introuvable' }, 404)
  const tree = await c.env.DB.prepare(`SELECT * FROM trees WHERE id = ?`).bind(id).first()
  const { results: blocks } = await c.env.DB.prepare(
    `SELECT * FROM blocks WHERE tree_id = ? ORDER BY created_at ASC`
  ).bind(id).all()
  return c.json({ tree, blocks })
})

// ---------- BLOCKS + LAYERS ----------

// Créer un bloc racine (tronc) dans un arbre
app.post('/api/trees/:id/blocks', requireAuth, async (c) => {
  const treeId = Number(c.req.param('id'))
  if (!(await ownTree(c, treeId))) return c.json({ error: 'Introuvable' }, 404)
  const { content } = await c.req.json().catch(() => ({}))
  if (!content || !content.trim()) return c.json({ error: 'Contenu requis' }, 400)

  const res = await c.env.DB.prepare(
    `INSERT INTO blocks (tree_id, parent_id, layer_type, content) VALUES (?, NULL, NULL, ?)`
  ).bind(treeId, content.trim()).run()
  const blockId = res.meta.last_row_id as number
  await c.env.DB.prepare(`INSERT INTO block_versions (block_id, content) VALUES (?, ?)`).bind(blockId, content.trim()).run()
  await touchTree(c, treeId)
  const block = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(blockId).first()
  return c.json({ block })
})

// Ajouter une couche (= nouveau bloc enfant) sur un bloc parent
app.post('/api/blocks/:id/layers', requireAuth, async (c) => {
  const parentId = Number(c.req.param('id'))
  const parent = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(parentId).first()
  if (!parent) return c.json({ error: 'Bloc parent introuvable' }, 404)
  if (!(await ownTree(c, parent.tree_id as number))) return c.json({ error: 'Introuvable' }, 404)

  const { layerType, content, anchorStart, anchorEnd, anchorQuote } = await c.req.json().catch(() => ({}))
  if (!LAYER_TYPES.includes(layerType)) return c.json({ error: 'Type de couche invalide' }, 400)
  if (!content || !content.trim()) return c.json({ error: 'Contenu requis' }, 400)

  const res = await c.env.DB.prepare(
    `INSERT INTO blocks (tree_id, parent_id, layer_type, content, anchor_start, anchor_end, anchor_quote)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    parent.tree_id, parentId, layerType, content.trim(),
    anchorStart ?? null, anchorEnd ?? null, anchorQuote ?? null
  ).run()
  const blockId = res.meta.last_row_id as number
  await c.env.DB.prepare(`INSERT INTO block_versions (block_id, content) VALUES (?, ?)`).bind(blockId, content.trim()).run()
  await touchTree(c, parent.tree_id as number)
  const block = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(blockId).first()
  return c.json({ block })
})

// Modifier le contenu d'un bloc (crée une nouvelle version)
app.put('/api/blocks/:id', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  const block = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(id).first()
  if (!block) return c.json({ error: 'Introuvable' }, 404)
  if (!(await ownTree(c, block.tree_id as number))) return c.json({ error: 'Introuvable' }, 404)

  const { content } = await c.req.json().catch(() => ({}))
  if (!content || !content.trim()) return c.json({ error: 'Contenu requis' }, 400)

  // Nouvelle version seulement si le contenu change
  if (content.trim() !== block.content) {
    await c.env.DB.prepare(`INSERT INTO block_versions (block_id, content) VALUES (?, ?)`).bind(id, content.trim()).run()
    await c.env.DB.prepare(
      `UPDATE blocks SET content = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(content.trim(), id).run()
    await touchTree(c, block.tree_id as number)
  }
  const updated = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(id).first()
  return c.json({ block: updated })
})

// Supprimer un bloc (et ses couches enfants en cascade)
app.delete('/api/blocks/:id', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  const block = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(id).first()
  if (!block) return c.json({ error: 'Introuvable' }, 404)
  if (!(await ownTree(c, block.tree_id as number))) return c.json({ error: 'Introuvable' }, 404)
  await c.env.DB.prepare(`DELETE FROM blocks WHERE id = ?`).bind(id).run()
  await touchTree(c, block.tree_id as number)
  return c.json({ ok: true })
})

// Historique d'un bloc
app.get('/api/blocks/:id/versions', requireAuth, async (c) => {
  const id = Number(c.req.param('id'))
  const block = await c.env.DB.prepare(`SELECT * FROM blocks WHERE id = ?`).bind(id).first()
  if (!block) return c.json({ error: 'Introuvable' }, 404)
  if (!(await ownTree(c, block.tree_id as number))) return c.json({ error: 'Introuvable' }, 404)
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM block_versions WHERE block_id = ? ORDER BY created_at DESC`
  ).bind(id).all()
  return c.json({ versions: results })
})

async function touchTree(c: any, treeId: number) {
  await c.env.DB.prepare(`UPDATE trees SET updated_at = datetime('now') WHERE id = ?`).bind(treeId).run()
}

// ---------- PAGE (SPA) ----------
app.get('*', (c) => c.html(renderApp()))

export default app
