/* PenseMieux — App frontend (vanilla JS + D3) */
(function () {
  'use strict';

  // ---------- Config couches ----------
  const LAYERS = {
    explication: { label: 'Explication', color: '#3b82f6', icon: 'fa-lightbulb' },
    recul:       { label: 'Prise de recul', color: '#a855f7', icon: 'fa-mountain-sun' },
    nuance:      { label: 'Nuance', color: '#f59e0b', icon: 'fa-code-branch' },
    contexte:    { label: 'Contexte', color: '#22c55e', icon: 'fa-layer-group' },
  };
  const TRONC_COLOR = '#64748b';
  function layerColor(t) { return t ? LAYERS[t].color : TRONC_COLOR; }
  function layerLabel(t) { return t ? LAYERS[t].label : 'Pensée racine'; }
  function layerIcon(t) { return t ? LAYERS[t].icon : 'fa-seedling'; }

  // ---------- État ----------
  const state = { user: null, trees: [], currentTree: null, blocks: [] };
  let treeZoom = null, treeSvgSel = null;

  const app = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');

  // ---------- API ----------
  async function api(path, method, body) {
    const opts = { method: method || 'GET', headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch('/api' + path, opts);
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(data.error || 'Erreur serveur');
    return data;
  }

  // ---------- Utils ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function parseDate(iso) {
    if (!iso) return null;
    const d = new Date(iso.replace(' ', 'T') + (iso.includes('Z') ? '' : 'Z'));
    return isNaN(d) ? null : d;
  }
  function fmtDate(iso) {
    const d = parseDate(iso); if (!d) return iso || '';
    return d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function relDate(iso) {
    const d = parseDate(iso); if (!d) return '';
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "à l'instant";
    if (diff < 3600) return Math.floor(diff / 60) + ' min';
    if (diff < 86400) return Math.floor(diff / 3600) + ' h';
    if (diff < 604800) return Math.floor(diff / 86400) + ' j';
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  }
  function toast(msg, isErr) {
    const t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    toastRoot.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 300); }, 2600);
  }
  function truncate(s, n) { s = s || ''; return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  // ---------- Modal ----------
  function openSheet(html) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = '<div class="sheet"><div class="sheet-handle"></div>' + html + '</div>';
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeSheet(); });
    modalRoot.appendChild(overlay);
    return overlay;
  }
  function closeSheet() { modalRoot.innerHTML = ''; }

  // ====================================================
  //  AUTH
  // ====================================================
  function renderAuth(mode) {
    mode = mode || 'login';
    const isLogin = mode === 'login';
    app.innerHTML =
      '<div class="auth-wrap"><div class="auth-card">' +
        '<div class="brand"><div class="brand-logo">🌳</div><h1>PenseMieux</h1>' +
        '<p>Structurez vos pensées, prenez du recul.</p></div>' +
        '<div id="auth-err"></div>' +
        (isLogin ? '' : '<div class="field"><label>Nom (optionnel)</label><input id="f-name" type="text" placeholder="Comment vous appeler ?"></div>') +
        '<div class="field"><label>Email</label><input id="f-email" type="email" autocomplete="email" placeholder="vous@exemple.com"></div>' +
        '<div class="field"><label>Mot de passe</label><input id="f-pass" type="password" autocomplete="' + (isLogin ? 'current-password' : 'new-password') + '" placeholder="••••••••"></div>' +
        '<button class="btn" id="auth-submit">' + (isLogin ? 'Se connecter' : 'Créer mon compte') + '</button>' +
        '<div class="auth-switch">' + (isLogin ? "Pas encore de compte ? <a id='to-signup'>S'inscrire</a>" : "Déjà un compte ? <a id='to-login'>Se connecter</a>") + '</div>' +
      '</div></div>';

    const submit = document.getElementById('auth-submit');
    const errBox = document.getElementById('auth-err');
    function showErr(m) { errBox.innerHTML = '<div class="auth-error">' + esc(m) + '</div>'; }

    async function doAuth() {
      const email = document.getElementById('f-email').value.trim();
      const pass = document.getElementById('f-pass').value;
      const name = isLogin ? null : (document.getElementById('f-name').value.trim() || null);
      if (!email || !pass) { showErr('Email et mot de passe requis'); return; }
      submit.disabled = true; submit.textContent = '...';
      try {
        const path = isLogin ? '/auth/login' : '/auth/signup';
        const data = await api(path, 'POST', { email: email, password: pass, displayName: name });
        state.user = data.user;
        await loadForest();
      } catch (e) {
        showErr(e.message); submit.disabled = false;
        submit.textContent = isLogin ? 'Se connecter' : 'Créer mon compte';
      }
    }
    submit.addEventListener('click', doAuth);
    document.getElementById('f-pass').addEventListener('keydown', function (e) { if (e.key === 'Enter') doAuth(); });
    const toSignup = document.getElementById('to-signup');
    const toLogin = document.getElementById('to-login');
    if (toSignup) toSignup.addEventListener('click', function () { renderAuth('signup'); });
    if (toLogin) toLogin.addEventListener('click', function () { renderAuth('login'); });
  }

  async function logout() {
    try { await api('/auth/logout', 'POST'); } catch (e) {}
    state.user = null; state.trees = []; state.currentTree = null; state.blocks = [];
    renderAuth('login');
  }

  // ====================================================
  //  FORÊT (liste des arbres)
  // ====================================================
  async function loadForest() {
    try {
      const data = await api('/trees');
      state.trees = data.trees || [];
      renderForest();
    } catch (e) { toast(e.message, true); renderAuth('login'); }
  }

  function renderForest() {
    state.currentTree = null;
    let cards;
    if (state.trees.length === 0) {
      cards = '<div class="empty-state"><div class="big">🌲</div><h3>Votre forêt est vide</h3>' +
        "<p>Plantez votre premier arbre de réflexion. Chaque arbre explore un sujet, branche après branche.</p>" +
        '<button class="btn" id="empty-new" style="max-width:240px;margin:0 auto;">🌱 Planter un arbre</button></div>';
    } else {
      cards = '<div class="tree-grid">' + state.trees.map(function (t) {
        return '<div class="tree-card" data-id="' + t.id + '">' +
          '<div class="tree-ico">🌳</div>' +
          '<div class="tree-body"><h3>' + esc(t.title) + '</h3>' +
          '<p>' + (t.description ? esc(t.description) : '<span style="opacity:.5">Aucune description</span>') + '</p></div>' +
          '<div class="tree-meta">' + (t.block_count || 0) + ' bloc' + (t.block_count > 1 ? 's' : '') + '<br>' + relDate(t.updated_at) + '</div>' +
          '</div>';
      }).join('') + '</div>';
    }

    app.innerHTML =
      '<div class="topbar"><div class="title">🌳 <span>PenseMieux</span></div>' +
        '<button class="icon-btn" id="btn-logout" title="Déconnexion"><i class="fas fa-right-from-bracket"></i></button></div>' +
      '<div class="content"><div class="section-head"><div><h2>Ma forêt</h2>' +
        '<div class="sub">Bonjour ' + esc(state.user.displayName || '') + ' — ' + state.trees.length + ' arbre' + (state.trees.length > 1 ? 's' : '') + '</div></div></div>' +
        cards + '</div>' +
      (state.trees.length > 0 ? '<button class="fab" id="fab-new"><i class="fas fa-plus"></i></button>' : '');

    document.getElementById('btn-logout').addEventListener('click', logout);
    const fab = document.getElementById('fab-new'); if (fab) fab.addEventListener('click', newTreeSheet);
    const en = document.getElementById('empty-new'); if (en) en.addEventListener('click', newTreeSheet);
    document.querySelectorAll('.tree-card').forEach(function (el) {
      el.addEventListener('click', function () { openTree(Number(el.getAttribute('data-id'))); });
    });
  }

  function newTreeSheet() {
    openSheet(
      '<h3>🌱 Nouvel arbre de réflexion</h3><div class="sub">Un arbre = un sujet à explorer.</div>' +
      '<div class="field"><label>Sujet / Titre</label><input id="t-title" type="text" placeholder="Ex : Faut-il quitter mon job ?"></div>' +
      '<div class="field"><label>Description (optionnel)</label><input id="t-desc" type="text" placeholder="Quelques mots de contexte"></div>' +
      '<div class="row"><button class="btn secondary" id="t-cancel">Annuler</button><button class="btn" id="t-save">Planter</button></div>'
    );
    document.getElementById('t-cancel').addEventListener('click', closeSheet);
    document.getElementById('t-title').focus();
    document.getElementById('t-save').addEventListener('click', async function () {
      const title = document.getElementById('t-title').value.trim();
      const desc = document.getElementById('t-desc').value.trim();
      if (!title) { toast('Titre requis', true); return; }
      try {
        const data = await api('/trees', 'POST', { title: title, description: desc });
        closeSheet(); toast('Arbre planté 🌱');
        await openTree(data.tree.id);
      } catch (e) { toast(e.message, true); }
    });
  }

  // ====================================================
  //  ARBRE (vue 2D)
  // ====================================================
  async function openTree(id) {
    try {
      const data = await api('/trees/' + id);
      state.currentTree = data.tree;
      state.blocks = data.blocks || [];
      renderTreeView();
    } catch (e) { toast(e.message, true); }
  }

  function renderTreeView() {
    const t = state.currentTree;
    const legend = '<div class="legend">' +
      '<div class="lg"><span class="dot" style="background:' + TRONC_COLOR + '"></span>Racine</div>' +
      Object.keys(LAYERS).map(function (k) {
        return '<div class="lg"><span class="dot" style="background:' + LAYERS[k].color + '"></span>' + LAYERS[k].label + '</div>';
      }).join('') + '</div>';

    app.innerHTML =
      '<div class="topbar">' +
        '<button class="icon-btn" id="back"><i class="fas fa-arrow-left"></i></button>' +
        '<div class="title"><span class="crumb">Forêt /</span> <span class="tree-name">' + esc(t.title) + '</span></div>' +
        '<button class="icon-btn" id="tree-menu"><i class="fas fa-ellipsis-vertical"></i></button>' +
      '</div>' +
      '<div class="tree-view"><svg id="tree-svg"></svg></div>' +
      legend +
      '<div class="tree-actions">' +
        '<button class="icon-btn" id="recenter" title="Recentrer"><i class="fas fa-crosshairs"></i></button>' +
        '<button class="fab" id="add-root" title="Nouvelle pensée racine"><i class="fas fa-plus"></i></button>' +
      '</div>';

    document.getElementById('back').addEventListener('click', renderForest);
    document.getElementById('add-root').addEventListener('click', newRootSheet);
    document.getElementById('recenter').addEventListener('click', function () { drawTree(true); });
    document.getElementById('tree-menu').addEventListener('click', treeMenuSheet);
    drawTree(true);
  }

  function treeMenuSheet() {
    const t = state.currentTree;
    openSheet(
      '<h3>' + esc(t.title) + '</h3><div class="sub">' + (t.description ? esc(t.description) : 'Options de l\'arbre') + '</div>' +
      '<div class="action-grid">' +
        '<button class="btn secondary" id="edit-tree"><i class="fas fa-pen"></i>Renommer</button>' +
        '<button class="btn danger" id="del-tree"><i class="fas fa-trash"></i>Supprimer</button>' +
      '</div><button class="btn ghost" id="m-cancel">Fermer</button>'
    );
    document.getElementById('m-cancel').addEventListener('click', closeSheet);
    document.getElementById('edit-tree').addEventListener('click', function () {
      closeSheet();
      openSheet('<h3>Renommer l\'arbre</h3>' +
        '<div class="field"><label>Titre</label><input id="et-title" type="text" value="' + esc(t.title) + '"></div>' +
        '<div class="field"><label>Description</label><input id="et-desc" type="text" value="' + esc(t.description || '') + '"></div>' +
        '<div class="row"><button class="btn secondary" id="et-cancel">Annuler</button><button class="btn" id="et-save">Enregistrer</button></div>');
      document.getElementById('et-cancel').addEventListener('click', closeSheet);
      document.getElementById('et-save').addEventListener('click', async function () {
        const title = document.getElementById('et-title').value.trim();
        const desc = document.getElementById('et-desc').value.trim();
        if (!title) { toast('Titre requis', true); return; }
        try {
          const data = await api('/trees/' + t.id, 'PUT', { title: title, description: desc });
          state.currentTree = data.tree; closeSheet(); renderTreeView(); toast('Mis à jour');
        } catch (e) { toast(e.message, true); }
      });
    });
    document.getElementById('del-tree').addEventListener('click', async function () {
      if (!confirm('Supprimer cet arbre et toutes ses pensées ? Action irréversible.')) return;
      try { await api('/trees/' + t.id, 'DELETE'); closeSheet(); await loadForest(); toast('Arbre supprimé'); }
      catch (e) { toast(e.message, true); }
    });
  }

  // ---------- Construction de l'arbre D3 ----------
  function buildHierarchy() {
    // racine virtuelle reliant tous les blocs racine
    const byId = {};
    state.blocks.forEach(function (b) { byId[b.id] = Object.assign({}, b, { children: [] }); });
    const roots = [];
    state.blocks.forEach(function (b) {
      if (b.parent_id && byId[b.parent_id]) byId[b.parent_id].children.push(byId[b.id]);
      else roots.push(byId[b.id]);
    });
    return { id: 'virtual', virtual: true, content: state.currentTree.title, children: roots };
  }

  function drawTree(recenter) {
    const svgEl = document.getElementById('tree-svg');
    if (!svgEl) return;
    const W = svgEl.clientWidth, H = svgEl.clientHeight;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (state.blocks.length === 0) {
      svg.append('text').attr('x', W / 2).attr('y', H / 2 - 10).attr('text-anchor', 'middle')
        .attr('fill', '#94a3b8').attr('font-size', 16).text('Aucune pensée pour l\'instant.');
      svg.append('text').attr('x', W / 2).attr('y', H / 2 + 16).attr('text-anchor', 'middle')
        .attr('fill', '#64748b').attr('font-size', 13).text('Touchez + pour écrire votre première pensée.');
      return;
    }

    const g = svg.append('g');
    const root = d3.hierarchy(buildHierarchy());
    const NODE_W = 200, NODE_H = 78;
    const layout = d3.tree().nodeSize([NODE_H + 34, NODE_W + 70])
      .separation(function (a, b) { return a.parent === b.parent ? 1 : 1.25; });
    layout(root);

    // liens
    g.selectAll('.link').data(root.links().filter(function (l) { return !l.source.data.virtual; }))
      .enter().append('path')
      .attr('fill', 'none')
      .attr('stroke', function (l) { return layerColor(l.target.data.layer_type); })
      .attr('stroke-width', 2.5).attr('stroke-opacity', 0.7)
      .attr('d', d3.linkHorizontal().x(function (d) { return d.y; }).y(function (d) { return d.x; }));

    // noeuds (on saute le virtuel)
    const nodes = g.selectAll('.node').data(root.descendants().filter(function (d) { return !d.data.virtual; }))
      .enter().append('g').attr('class', 'node-card')
      .attr('transform', function (d) { return 'translate(' + d.y + ',' + d.x + ')'; })
      .on('click', function (e, d) { openBlockDetail(d.data.id); });

    nodes.append('rect')
      .attr('x', -NODE_W / 2).attr('y', -NODE_H / 2).attr('width', NODE_W).attr('height', NODE_H)
      .attr('rx', 14).attr('fill', '#1e293b')
      .attr('stroke', function (d) { return layerColor(d.data.layer_type); }).attr('stroke-width', 2.5);

    // barre de couleur à gauche
    nodes.append('rect')
      .attr('x', -NODE_W / 2).attr('y', -NODE_H / 2).attr('width', 6).attr('height', NODE_H)
      .attr('rx', 3).attr('fill', function (d) { return layerColor(d.data.layer_type); });

    // type
    nodes.append('text')
      .attr('x', -NODE_W / 2 + 16).attr('y', -NODE_H / 2 + 20)
      .attr('fill', function (d) { return layerColor(d.data.layer_type); })
      .attr('font-size', 11).attr('font-weight', 700)
      .text(function (d) { return layerLabel(d.data.layer_type).toUpperCase(); });

    // contenu (2 lignes)
    nodes.each(function (d) {
      const sel = d3.select(this);
      const words = (d.data.content || '').replace(/\n/g, ' ').split(' ');
      const lines = []; let cur = '';
      for (let i = 0; i < words.length; i++) {
        if ((cur + ' ' + words[i]).length > 26) { lines.push(cur); cur = words[i]; }
        else cur = cur ? cur + ' ' + words[i] : words[i];
        if (lines.length >= 2) break;
      }
      if (cur && lines.length < 2) lines.push(cur);
      const truncated = (lines.join(' ').length < (d.data.content || '').replace(/\n/g, ' ').length);
      lines.forEach(function (ln, i) {
        let text = ln;
        if (i === lines.length - 1 && truncated) text = text.slice(0, 24) + '…';
        sel.append('text').attr('x', -NODE_W / 2 + 16).attr('y', -NODE_H / 2 + 42 + i * 17)
          .attr('fill', '#e2e8f0').attr('font-size', 13).text(text);
      });
    });

    // indicateur enfants
    nodes.filter(function (d) { return d.children || d._children || (d.data.children && d.data.children.length); })
      .append('circle').attr('cx', NODE_W / 2).attr('cy', 0).attr('r', 4)
      .attr('fill', function (d) { return layerColor(d.data.layer_type); });

    // zoom / pan
    treeZoom = d3.zoom().scaleExtent([0.3, 2.2]).on('zoom', function (e) { g.attr('transform', e.transform); });
    treeSvgSel = svg;
    svg.call(treeZoom);

    if (recenter) {
      const bounds = g.node().getBBox();
      const scale = Math.min(0.95, 0.9 / Math.max(bounds.width / W, bounds.height / H));
      const tx = W / 2 - scale * (bounds.x + bounds.width / 2);
      const ty = H / 2 - scale * (bounds.y + bounds.height / 2);
      svg.transition().duration(400).call(treeZoom.transform, d3.zoomIdentity.translate(tx, ty).scale(scale));
    }
  }

  // ====================================================
  //  BLOCS : création, détail, couches, historique
  // ====================================================
  function newRootSheet() {
    openSheet(
      '<h3>🌱 Nouvelle pensée racine</h3><div class="sub">Le point de départ d\'une branche de réflexion.</div>' +
      '<textarea id="b-content" placeholder="Écrivez votre pensée..."></textarea>' +
      '<div class="row"><button class="btn secondary" id="b-cancel">Annuler</button><button class="btn" id="b-save">Créer</button></div>'
    );
    document.getElementById('b-cancel').addEventListener('click', closeSheet);
    document.getElementById('b-content').focus();
    document.getElementById('b-save').addEventListener('click', async function () {
      const content = document.getElementById('b-content').value.trim();
      if (!content) { toast('Écrivez quelque chose', true); return; }
      try {
        await api('/trees/' + state.currentTree.id + '/blocks', 'POST', { content: content });
        closeSheet(); await reloadBlocks(); toast('Pensée plantée 🌱');
      } catch (e) { toast(e.message, true); }
    });
  }

  async function reloadBlocks() {
    const data = await api('/trees/' + state.currentTree.id);
    state.currentTree = data.tree; state.blocks = data.blocks || [];
    drawTree(false);
  }

  function getBlock(id) { return state.blocks.find(function (b) { return b.id === id; }); }

  function openBlockDetail(id) {
    const b = getBlock(id);
    if (!b) return;
    const color = layerColor(b.layer_type);
    let anchorHtml = '';
    if (b.parent_id) {
      if (b.anchor_quote) {
        anchorHtml = '<div class="block-anchor">Couche posée sur : <span class="q">« ' + esc(truncate(b.anchor_quote, 80)) + ' »</span></div>';
      } else {
        anchorHtml = '<div class="block-anchor">Couche posée sur <strong>l\'ensemble</strong> de la pensée parente</div>';
      }
    }
    openSheet(
      '<div class="block-detail">' +
      '<div class="layer-badge" style="background:' + color + '22;color:' + color + '"><i class="fas ' + layerIcon(b.layer_type) + '"></i> ' + layerLabel(b.layer_type) + '</div>' +
      anchorHtml +
      '<div class="block-content-box">' + esc(b.content) + '</div>' +
      '<div class="block-meta"><i class="far fa-clock"></i> Modifié le ' + fmtDate(b.updated_at) + '</div>' +
      '<div class="action-grid">' +
        '<button class="btn secondary" id="bd-layer"><i class="fas fa-plus"></i>Ajouter une couche</button>' +
        '<button class="btn secondary" id="bd-edit"><i class="fas fa-pen"></i>Modifier</button>' +
        '<button class="btn secondary" id="bd-history"><i class="fas fa-clock-rotate-left"></i>Historique</button>' +
        '<button class="btn danger" id="bd-del"><i class="fas fa-trash"></i>Supprimer</button>' +
      '</div>' +
      '<button class="btn ghost" id="bd-close">Fermer</button>' +
      '</div>'
    );
    document.getElementById('bd-close').addEventListener('click', closeSheet);
    document.getElementById('bd-layer').addEventListener('click', function () { closeSheet(); addLayerSheet(b.id); });
    document.getElementById('bd-edit').addEventListener('click', function () { closeSheet(); editBlockSheet(b.id); });
    document.getElementById('bd-history').addEventListener('click', function () { closeSheet(); historySheet(b.id); });
    document.getElementById('bd-del').addEventListener('click', async function () {
      if (!confirm('Supprimer ce bloc et toutes ses couches enfants ?')) return;
      try { await api('/blocks/' + b.id, 'DELETE'); closeSheet(); await reloadBlocks(); toast('Bloc supprimé'); }
      catch (e) { toast(e.message, true); }
    });
  }

  function editBlockSheet(id) {
    const b = getBlock(id);
    openSheet(
      '<h3>Modifier la pensée</h3><div class="sub">Une nouvelle version sera enregistrée et datée.</div>' +
      '<textarea id="e-content">' + esc(b.content) + '</textarea>' +
      '<div class="row"><button class="btn secondary" id="e-cancel">Annuler</button><button class="btn" id="e-save">Enregistrer</button></div>'
    );
    document.getElementById('e-cancel').addEventListener('click', function () { closeSheet(); openBlockDetail(id); });
    document.getElementById('e-save').addEventListener('click', async function () {
      const content = document.getElementById('e-content').value.trim();
      if (!content) { toast('Le contenu ne peut pas être vide', true); return; }
      try {
        await api('/blocks/' + id, 'PUT', { content: content });
        closeSheet(); await reloadBlocks(); toast('Pensée mise à jour');
      } catch (e) { toast(e.message, true); }
    });
  }

  // Ajout de couche : sélection optionnelle d'une portion de texte
  function addLayerSheet(parentId) {
    const parent = getBlock(parentId);
    let selType = null;
    let anchor = { start: null, end: null, quote: null };

    openSheet(
      '<h3>Ajouter une couche</h3>' +
      '<div class="sub">Posez la couche sur toute la pensée, ou surlignez une portion ci-dessous.</div>' +
      '<div class="selectable-text" id="sel-text">' + esc(parent.content) + '</div>' +
      '<div class="sel-hint"><i class="fas fa-hand-pointer"></i> Sélectionnez une partie du texte (optionnel)</div>' +
      '<div id="sel-info"></div>' +
      '<label style="display:block;font-size:13px;color:#94a3b8;margin-bottom:8px;font-weight:500;">Type de couche</label>' +
      '<div class="layer-types" id="layer-types">' +
        Object.keys(LAYERS).map(function (k) {
          return '<div class="layer-opt" data-type="' + k + '" style="border-color:transparent">' +
            '<span class="ico" style="color:' + LAYERS[k].color + '"><i class="fas ' + LAYERS[k].icon + '"></i></span>' +
            '<span class="name">' + LAYERS[k].label + '</span></div>';
        }).join('') +
      '</div>' +
      '<textarea id="l-content" placeholder="Que voulez-vous ajouter ?"></textarea>' +
      '<div class="row"><button class="btn secondary" id="l-cancel">Annuler</button><button class="btn" id="l-save" disabled>Ajouter la couche</button></div>'
    );

    const saveBtn = document.getElementById('l-save');
    function refreshSave() {
      const has = selType && document.getElementById('l-content').value.trim();
      saveBtn.disabled = !has;
    }

    // sélection de portion
    const selText = document.getElementById('sel-text');
    function handleSelection() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (!selText.contains(range.commonAncestorContainer)) return;
      // calcul offset par rapport au texte du bloc
      const pre = document.createRange();
      pre.selectNodeContents(selText);
      pre.setEnd(range.startContainer, range.startOffset);
      const start = pre.toString().length;
      const selected = sel.toString();
      const end = start + selected.length;
      if (selected.trim().length > 0) {
        anchor = { start: start, end: end, quote: selected };
        document.getElementById('sel-info').innerHTML = '<div class="sel-quote">📌 « ' + esc(truncate(selected, 90)) + ' »</div>';
      }
    }
    selText.addEventListener('mouseup', handleSelection);
    selText.addEventListener('touchend', function () { setTimeout(handleSelection, 50); });

    document.querySelectorAll('#layer-types .layer-opt').forEach(function (el) {
      el.addEventListener('click', function () {
        document.querySelectorAll('#layer-types .layer-opt').forEach(function (o) { o.classList.remove('active'); o.style.borderColor = 'transparent'; });
        el.classList.add('active');
        selType = el.getAttribute('data-type');
        el.style.borderColor = LAYERS[selType].color;
        refreshSave();
      });
    });
    document.getElementById('l-content').addEventListener('input', refreshSave);
    document.getElementById('l-cancel').addEventListener('click', function () { closeSheet(); openBlockDetail(parentId); });
    saveBtn.addEventListener('click', async function () {
      const content = document.getElementById('l-content').value.trim();
      if (!selType || !content) return;
      try {
        await api('/blocks/' + parentId + '/layers', 'POST', {
          layerType: selType, content: content,
          anchorStart: anchor.start, anchorEnd: anchor.end, anchorQuote: anchor.quote
        });
        closeSheet(); await reloadBlocks(); toast('Couche ajoutée');
      } catch (e) { toast(e.message, true); }
    });
  }

  async function historySheet(id) {
    const b = getBlock(id);
    openSheet('<h3>Historique</h3><div class="sub">Versions successives de cette pensée.</div><div id="hist-body"><div class="spinner"></div></div><button class="btn ghost" id="h-close" style="margin-top:10px;">Fermer</button>');
    document.getElementById('h-close').addEventListener('click', function () { closeSheet(); openBlockDetail(id); });
    try {
      const data = await api('/blocks/' + id + '/versions');
      const versions = data.versions || [];
      const html = versions.map(function (v, i) {
        return '<div class="version-item' + (i === 0 ? ' current' : '') + '">' +
          '<div class="v-date"><span>' + fmtDate(v.created_at) + '</span>' + (i === 0 ? '<span class="badge-cur">Version actuelle</span>' : '<span>v' + (versions.length - i) + '</span>') + '</div>' +
          '<div class="v-content">' + esc(v.content) + '</div></div>';
      }).join('');
      document.getElementById('hist-body').innerHTML = html || '<p style="color:#64748b">Aucune version.</p>';
    } catch (e) { document.getElementById('hist-body').innerHTML = '<p style="color:#fca5a5">' + esc(e.message) + '</p>'; }
  }

  // ====================================================
  //  Boot + resize
  // ====================================================
  let resizeTimer = null;
  window.addEventListener('resize', function () {
    if (state.currentTree) { clearTimeout(resizeTimer); resizeTimer = setTimeout(function () { drawTree(false); }, 200); }
  });

  async function boot() {
    try {
      const data = await api('/auth/me');
      if (data.user) { state.user = data.user; await loadForest(); }
      else renderAuth('login');
    } catch (e) { renderAuth('login'); }
  }

  boot();
})();
