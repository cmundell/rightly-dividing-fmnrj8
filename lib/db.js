// Data access layer. Uses Node's built-in SQLite (reads from disk, low memory) and falls back
// to sql.js (WASM, loads the file into memory) if the runtime lacks node:sqlite.
// Kept free of Electron imports so it can be tested with plain Node.
'use strict';
const fs = require('fs');

class TskDb {
  static async open(dbPath) {
    const self = new TskDb();
    try {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(dbPath, { readOnly: true });
      self.native = db;
      self.engine = 'node:sqlite';
    } catch {
      const initSqlJs = require('sql.js');
      const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
      const SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) });
      self.db = new SQL.Database(fs.readFileSync(dbPath));
      self.engine = 'sql.js';
    }
    self._loadIndex();
    return self;
  }

  _all(sql, params = []) {
    if (this.native) return this.native.prepare(sql).all(...params).map((r) => ({ ...r }));
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const out = [];
      while (stmt.step()) out.push(stmt.getAsObject());
      return out;
    } finally {
      stmt.free();
    }
  }

  _loadIndex() {
    this.books = this._all('SELECT id, name, abbr, testament, chapters FROM books ORDER BY id');
    this.bookById = new Map(this.books.map((b) => [b.id, b]));
    // Compact verse location index: id -> [book, ch, vs]
    const rows = this._all('SELECT id, book, ch, vs FROM verses ORDER BY id');
    this.loc = new Array(rows.length + 1);
    this.firstId = new Map(); // "book:ch" -> first verse id
    this.verseCount = new Map(); // "book:ch" -> count
    for (const r of rows) {
      this.loc[r.id] = [r.book, r.ch, r.vs];
      const key = `${r.book}:${r.ch}`;
      if (!this.firstId.has(key)) this.firstId.set(key, r.id);
      this.verseCount.set(key, (this.verseCount.get(key) || 0) + 1);
    }
    try {
      this.enhanced = !!this._all("SELECT sqlite_compileoption_used('ENABLE_FTS3_PARENTHESIS') AS p")[0].p;
    } catch {
      this.enhanced = false;
    }
    this.meta = Object.fromEntries(this._all('SELECT key, value FROM meta').map((r) => [r.key, r.value]));
    // Verse ids that have at least one TSK group
    this.hasRefs = new Set(this._all('SELECT DISTINCT verse_id AS v FROM xgroups').map((r) => r.v));
  }

  col() {
    return 'kjv'; // v3 is KJV-only
  }

  label(startId, endId = startId) {
    const [b1, c1, v1] = this.loc[startId];
    const [b2, c2, v2] = this.loc[endId];
    const ab = this.bookById.get(b1).abbr;
    if (startId === endId) return `${ab} ${c1}:${v1}`;
    if (b1 !== b2) return `${ab} ${c1}:${v1} – ${this.bookById.get(b2).abbr} ${c2}:${v2}`;
    if (c1 !== c2) return `${ab} ${c1}:${v1}–${c2}:${v2}`;
    return `${ab} ${c1}:${v1}-${v2}`;
  }

  fullLabel(id) {
    const [b, c, v] = this.loc[id];
    return `${this.bookById.get(b).name} ${c}:${v}`;
  }

  locate(id) {
    const [book, ch, vs] = this.loc[id];
    return { id, book, ch, vs };
  }

  verseId(book, ch, vs) {
    const first = this.firstId.get(`${book}:${ch}`);
    if (!first) return null;
    const n = this.verseCount.get(`${book}:${ch}`);
    const v = Math.min(Math.max(1, vs || 1), n);
    // verses are stored contiguously in canonical order
    const id = first + v - 1;
    return this.loc[id] && this.loc[id][2] === v ? id : first;
  }

  // 1.7.17: a book in numbers — chapters, verses, words, and its longest and shortest chapter
  bookFacts(book) {
    const rows = this._all(
      `SELECT ch, COUNT(*) AS v, MIN(id) AS first, SUM(length(trim(kjv)) - length(replace(trim(kjv), ' ', '')) + 1) AS w
        FROM verses WHERE book = ? GROUP BY ch ORDER BY ch`,
      [book]
    );
    if (!rows.length) return null;
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    const by = (f) => rows.reduce((a, r) => (f(r, a) ? r : a));
    const long = by((r, a) => r.v > a.v);
    const short = by((r, a) => r.v < a.v);
    return { chapters: rows.length, verses: sum('v'), words: sum('w'), longest: { ch: long.ch, v: long.v, id: long.first }, shortest: { ch: short.ch, v: short.v, id: short.first } };
  }

  chapter(book, ch, tr) {
    const c = this.col(tr);
    const b = this.bookById.get(book);
    if (!b) return null;
    ch = Math.min(Math.max(1, ch), b.chapters);
    const hasMarkup = this._hasTable('verse_markup');
    const verses = this._all(
      hasMarkup
        ? `SELECT v.id, v.vs, v.${c} AS text, m.para, m.ital, m.red FROM verses v LEFT JOIN verse_markup m ON m.verse_id = v.id
            WHERE v.book=? AND v.ch=? ORDER BY v.vs`
        : `SELECT id, vs, ${c} AS text FROM verses WHERE book=? AND ch=? ORDER BY vs`,
      [book, ch]
    ).map((v) => ({ ...v, hasRefs: this.hasRefs.has(v.id) }));
    return { book, ch, name: b.name, chapters: b.chapters, verses };
  }

  passage(startId, endId, tr) {
    const c = this.col(tr);
    const MAX = 60;
    const end = Math.min(endId, startId + MAX - 1);
    const verses = this._all(`SELECT id, vs, ch, ${c} AS text FROM verses WHERE id BETWEEN ? AND ? ORDER BY id`, [startId, end]);
    return { label: this.label(startId, endId), truncated: endId > end, verses, start: this.locate(startId) };
  }

  xrefs(verseId, tr) {
    const c = this.col(tr);
    const v = this._all(`SELECT id, book, ch, vs, ${c} AS text FROM verses WHERE id=?`, [verseId])[0];
    if (!v) return null;
    const groups = this._all(
      `SELECT g.id, g.sort, g.${c}_anchor AS anchor, t.start_id AS s, t.end_id AS e
         FROM xgroups g JOIN xtargets t ON t.group_id = g.id
        WHERE g.verse_id = ? ORDER BY g.sort, t.ord`,
      [verseId]
    );
    const out = [];
    let cur = null;
    for (const r of groups) {
      if (!cur || cur.id !== r.id) {
        cur = { id: r.id, sort: r.sort, anchor: r.anchor, refs: [] };
        out.push(cur);
      }
      cur.refs.push({ start: r.s, end: r.e, label: this.label(r.s, r.e) });
    }
    // Reverse lookup: other verses whose TSK entries point at this verse
    const back = this._all(
      `SELECT DISTINCT g.verse_id AS v FROM xtargets t JOIN xgroups g ON g.id = t.group_id
        WHERE t.start_id BETWEEN ? AND ? AND t.end_id >= ? ORDER BY g.verse_id`,
      [verseId - 400, verseId, verseId]
    ).map((r) => ({ start: r.v, end: r.v, label: this.label(r.v) }));
    return {
      verse: { ...v, label: this.fullLabel(verseId) },
      groups: out,
      total: out.reduce((n, g) => n + g.refs.length, 0),
      referencedBy: back.filter((r) => r.start !== verseId),
    };
  }

  // Turn a user's search text into a safe FTS4 MATCH expression.
  /**
   * Split a user's search into FTS terms to include and terms to exclude.
   * Supports: words (all required), "exact phrases", OR, -exclude, prefix*. "AND" is implied.
   */
  static queryParts(q) {
    const pos = [];
    const neg = [];
    const re = /(-?)"([^"]*)"|(\S+)/g;
    let m;
    while ((m = re.exec(q))) {
      let term;
      let isNeg = false;
      if (m[2] !== undefined) {
        const words = m[2].replace(/[^A-Za-z0-9' ]+/g, ' ').trim().toLowerCase();
        if (!words) continue;
        term = `"${words}"`;
        isNeg = m[1] === '-';
      } else {
        let t = m[3];
        if (/^(or|\|)$/i.test(t)) {
          if (pos.length && pos[pos.length - 1] !== 'OR') pos.push('OR');
          continue;
        }
        if (/^(and|&|\+)$/i.test(t)) continue; // all words are required anyway
        isNeg = t.startsWith('-') && t.length > 1;
        const star = t.endsWith('*');
        t = t.replace(/[^A-Za-z0-9']+/g, '').toLowerCase(); // lowercase so NOT/NEAR aren't operators
        if (!t) continue;
        term = `${t}${star ? '*' : ''}`;
      }
      (isNeg ? neg : pos).push(term);
    }
    while (pos.length && pos[pos.length - 1] === 'OR') pos.pop();
    while (pos.length && pos[0] === 'OR') pos.shift();
    return { pos: pos.join(' '), neg };
  }

  static toMatch(q, enhanced = false) {
    const { pos, neg } = TskDb.queryParts(q);
    if (!pos) return '';
    // Enhanced FTS syntax (ENABLE_FTS3_PARENTHESIS) excludes with NOT; standard syntax uses '-'
    const base = enhanced && /\bOR\b/.test(pos) ? `(${pos})` : pos;
    return [base, ...neg.map((t) => (enhanced ? `NOT ${t}` : `-${t}`))].join(' ');
  }

  /**
   * Full-text search over the KJV. Strong's numbers (G25, H2617) in the query restrict results
   * to verses that use that Hebrew/Greek word, and can be mixed with ordinary words.
   */
  search(query, tr, scope, limit = 200, offset = 0) {
    const strongs = [];
    const rest = String(query || '').replace(/\b([HGhg])0*(\d{1,4})[a-zA-Z]?\b/g, (_m, l, n) => {
      strongs.push(`${l.toUpperCase()}${n}`);
      return ' ';
    });
    const match = TskDb.toMatch(rest, this.enhanced);
    const parts = TskDb.queryParts(rest);
    if (!match && !strongs.length) {
      const error = parts.neg.length ? 'Add at least one word or Strong\'s number to search for, then use -word to leave words out.' : undefined;
      return { query, total: 0, results: [], strongs, error };
    }
    // Strong's search with only exclusions, e.g. "G25 -world": FTS can't run a pure NOT, so exclude by id
    const excludeOnly = !match && parts.neg.length ? parts.neg.join(' OR ') : null;

    const conds = [];
    const params = [];
    let from = 'verses v';
    if (match) {
      from = 'fts_kjv f JOIN verses v ON v.id = f.docid';
      conds.push('fts_kjv MATCH ?');
      params.push(match);
    }
    for (const s of strongs) {
      conds.push('v.id IN (SELECT verse_id FROM words WHERE strongs = ?)');
      params.push(s);
    }
    if (excludeOnly) {
      conds.push('v.id NOT IN (SELECT docid FROM fts_kjv WHERE fts_kjv MATCH ?)');
      params.push(excludeOnly);
    }
    if (scope === 'OT') conds.push('v.book <= 39');
    else if (scope === 'NT') conds.push('v.book >= 40');
    else if (Number(scope) > 0) {
      conds.push('v.book = ?');
      params.push(Number(scope));
    }
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    try {
      const total = this._all(`SELECT COUNT(*) AS n FROM ${from}${where}`, params)[0].n;
      // Hits per book (first page only) for the search-results chart
      const byBook = offset === 0 ? this._all(`SELECT v.book AS book, COUNT(*) AS n FROM ${from}${where} GROUP BY v.book ORDER BY v.book`, params) : null;
      const results = this._all(`SELECT v.id, v.kjv AS text FROM ${from}${where} ORDER BY v.id LIMIT ? OFFSET ?`, [
        ...params,
        limit,
        offset,
      ]).map((r) => ({ ...r, label: this.fullLabel(r.id) }));
      // For Strong's searches, report the English glosses so the UI can highlight them
      if (strongs.length && results.length) {
        const ids = results.map((r) => r.id);
        const ph = ids.map(() => '?').join(',');
        const sp = strongs.map(() => '?').join(',');
        const gl = this._all(
          `SELECT verse_id AS id, group_concat(gloss, ' · ') AS g FROM words
            WHERE verse_id IN (${ph}) AND strongs IN (${sp}) GROUP BY verse_id`,
          [...ids, ...strongs]
        );
        const m = new Map(gl.map((r) => [r.id, r.g]));
        results.forEach((r) => (r.glosses = m.get(r.id) || ''));
      }
      // 1.7.17: how many times each word or phrase occurs in the verses found, and in which forms ("heaven" 583,
      // "heavens" 133), from the search index's own match positions, so the numbers agree with the results
      let stats = null;
      try { stats = offset === 0 && match ? this.searchStats(parts, from, where, params) : null; } catch (e) { stats = null; } // counts are extra: never stop a search
      return { query, match, strongs, total, results, byBook, stats };
    } catch (e) {
      return { query, match, strongs, total: 0, results: [], error: 'Could not understand that search. Try plain words, "a phrase", or a Strong\'s number like G25.' };
    }
  }

  searchStats(parts, from, where, params) {
    const items = (String(parts.pos || '').match(/"[^"]*"|\S+/g) || []).filter((t) => t !== 'OR');
    if (!items.length || items.length > 6) return null;
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    // the verses found, kept for a moment, so each word can be counted within them
    const run = (sql, p = []) => (this.native ? this.native.prepare(sql).run(...p) : this.db.run(sql, p));
    run('CREATE TEMP TABLE IF NOT EXISTS found_ids (id INTEGER PRIMARY KEY)');
    run('DELETE FROM found_ids');
    run(`INSERT INTO found_ids SELECT v.id FROM ${from}${where}`, params);
    const one = (term) => {
      const rows = this._all(
        `SELECT offsets(fts_kjv) AS o, v.kjv AS t, v.book AS b, v.id AS id FROM fts_kjv JOIN found_ids h ON h.id = fts_kjv.docid
          JOIN verses v ON v.id = h.id WHERE fts_kjv MATCH ?`,
        [term]
      );
      const phrase = /^"/.test(term);
      const forms = new Map();
      let times = 0, ot = 0;
      for (const r of rows) {
        const o = r.o.split(' ').map(Number);
        const bytes = enc.encode(r.t);
        const hits = [];
        for (let i = 0; i < o.length; i += 4) hits.push({ term: o[i + 1], start: o[i + 2], size: o[i + 3] });
        hits.sort((a, b) => a.start - b.start);
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          if (h.term !== 0) continue; // a phrase is counted once, at its first word
          let end = h.start + h.size;
          if (phrase) { // the phrase as written in the verse: up to the end of its last word
            const words = term.replace(/"/g, '').trim().split(/\s+/).length;
            const last = hits.slice(i, i + words).pop();
            end = last.start + last.size;
          }
          const form = dec.decode(bytes.slice(h.start, end)).toLowerCase().replace(/[^a-z0-9']+/g, ' ');
          forms.set(form, (forms.get(form) || 0) + 1);
          times += 1;
          if (r.b <= 39) ot += 1;
        }
      }
      let first = null, last = null;
      for (const r of rows) { if (first === null || r.id < first) first = r.id; if (last === null || r.id > last) last = r.id; }
      return {
        term: term.replace(/"/g, ''), times, verses: rows.length, ot, nt: times - ot, forms: [...forms].sort((a, b) => b[1] - a[1]),
        first: first && { id: first, label: this.fullLabel(first) }, last: last && last !== first ? { id: last, label: this.fullLabel(last) } : null,
      };
    };
    const out = { items: items.map(one) };
    // several plain words: also how often they come together as a phrase ("fear not")
    const plain = items.every((t) => /^[a-z0-9']+$/i.test(t)) && !parts.neg.length;
    if (plain && items.length >= 2 && items.length <= 4) {
      const ph = `"${items.join(' ')}"`;
      const p = one(ph);
      if (p.times) out.phrase = p;
    }
    return out;
  }

  // 1.7.26: an English word of the KJV and the Hebrew/Greek words behind it. A verse counts for a word when the KJV
  // has the English word there and that Strong's word stands in the verse with the English word among Strong's own
  // list of its KJV renderings ("(be-)love(-ed)"). Nearly always the very word; a verse can hold two such words.
  behind(word) {
    const w = String(word || '').toLowerCase().replace(/[^a-z']/g, '');
    if (w.length < 2) return { word: w, verses: 0, items: [] };
    const run = (sql, p = []) => (this.native ? this.native.prepare(sql).run(...p) : this.db.run(sql, p));
    const re = new RegExp(`\\b${w}\\b`, 'i');
    const hits = this._all('SELECT v.id, v.kjv AS t FROM fts_kjv f JOIN verses v ON v.id = f.docid WHERE fts_kjv MATCH ?', [`"${w}"`]).filter((r) => re.test(r.t));
    run('CREATE TEMP TABLE IF NOT EXISTS behind_ids (id INTEGER PRIMARY KEY)');
    run('DELETE FROM behind_ids');
    for (let i = 0; i < hits.length; i += 400) {
      const part = hits.slice(i, i + 400);
      run(`INSERT OR IGNORE INTO behind_ids (id) VALUES ${part.map(() => '(?)').join(',')}`, part.map((r) => r.id));
    }
    const rows = this._all(`SELECT w.strongs AS id, s.lemma, s.xlit, s.def, s.kjv_def, COUNT(DISTINCT w.verse_id) AS n
        FROM words w JOIN behind_ids b ON b.id = w.verse_id JOIN strongs s ON s.id = w.strongs
        GROUP BY w.strongs`);
    const items = rows.filter((r) => re.test(String(r.kjv_def || '').replace(/[-(),]/g, ' ')))
      .sort((a, b) => b.n - a.n)
      .map((r) => ({ id: r.id, lemma: r.lemma, xlit: r.xlit, def: r.def, n: r.n }));
    return { word: w, verses: hits.length, items };
  }
  behindVerses(word, sid) {
    const w = String(word || '').toLowerCase().replace(/[^a-z']/g, '');
    const re = new RegExp(`\\b${w}\\b`, 'i');
    const rows = this._all(`SELECT v.id, v.kjv AS t FROM fts_kjv f JOIN verses v ON v.id = f.docid
        WHERE fts_kjv MATCH ? AND v.id IN (SELECT verse_id FROM words WHERE strongs = ?) ORDER BY v.id`, [`"${w}"`, sid]);
    return rows.filter((r) => re.test(r.t)).map((r) => ({ id: r.id, label: this.fullLabel(r.id), text: r.t }));
  }
  versesByIds(ids, tr) {
    const c = this.col(tr);
    if (!ids.length) return [];
    const ph = ids.map(() => '?').join(',');
    const rows = this._all(`SELECT id, ${c} AS text FROM verses WHERE id IN (${ph})`, ids);
    const map = new Map(rows.map((r) => [r.id, r]));
    return ids.filter((id) => map.has(id)).map((id) => ({ ...map.get(id), label: this.fullLabel(id) }));
  }

  // ---------- v2: word study ----------
  words(verseId) {
    return this._all(
      `SELECT w.pos, w.word, w.translit, w.gloss, w.strongs, w.lang, w.morph, m.expansion AS grammar,
              COALESCE(NULLIF(w.lemma, ''), s.lemma) AS lemma, s.xlit, s.def, s.kjv_def, s.uses
         FROM words w LEFT JOIN strongs s ON s.id = w.strongs LEFT JOIN morph m ON m.code = w.main_morph
        WHERE w.verse_id = ? ORDER BY w.pos`,
      [verseId]
    );
  }

  strong(id) {
    const e = this._all('SELECT * FROM strongs WHERE id = ?', [id])[0];
    if (!e) return null;
    // How STEPBible glosses this word across the Bible (top renderings)
    const glosses = this._all(
      `SELECT lower(trim(gloss, ' ,.;:!?')) AS g, COUNT(*) AS n FROM words WHERE strongs = ?
        GROUP BY g ORDER BY n DESC LIMIT 12`,
      [id]
    );
    return { ...e, glosses };
  }

  concordance(id, tr, limit = 150, offset = 0) {
    const c = this.col(tr);
    const total = this._all('SELECT COUNT(DISTINCT verse_id) AS n FROM words WHERE strongs = ?', [id])[0].n;
    const rows = this._all(
      `SELECT v.id, v.${c} AS text, group_concat(w.gloss, ' · ') AS glosses
         FROM (SELECT DISTINCT verse_id FROM words WHERE strongs = ? ORDER BY verse_id LIMIT ? OFFSET ?) x
         JOIN verses v ON v.id = x.verse_id
         JOIN words w ON w.verse_id = v.id AND w.strongs = ?
        GROUP BY v.id ORDER BY v.id`,
      [id, limit, offset, id]
    ).map((r) => ({ ...r, label: this.fullLabel(r.id) }));
    return { id, total, results: rows };
  }

  // ---------- v2: Webster 1828 ----------
  static headwordCandidates(word) {
    const w = String(word || '').toLowerCase().replace(/[^a-z']/g, '').replace(/'s$/, '').replace(/'/g, '');
    if (!w) return [];
    const IRREG = {
      hath: 'have', hast: 'have', doth: 'do', dost: 'do', saith: 'say', sayest: 'say', spake: 'speak', art: 'be',
      wast: 'be', wert: 'be', shalt: 'shall', wilt: 'will', canst: 'can', couldest: 'could', didst: 'do',
      begat: 'beget', begotten: 'beget', gat: 'get', brake: 'break', bare: 'bear', sware: 'swear', slew: 'slay',
      slain: 'slay', smote: 'smite', smitten: 'smite', wrought: 'work', clave: 'cleave', drave: 'drive',
      gave: 'give', given: 'give', went: 'go', gone: 'go', came: 'come', made: 'make', said: 'say', took: 'take',
      taken: 'take', knew: 'know', known: 'know', thee: 'thou', thy: 'thou', thine: 'thou', ye: 'you', saw: 'see',
      seen: 'see', men: 'man', women: 'woman', children: 'child', brethren: 'brother', feet: 'foot', oxen: 'ox',
    };
    const out = [w];
    if (IRREG[w]) out.push(IRREG[w]);
    const rules = [
      [/ieth$/, 'y'], [/ied$/, 'y'], [/ies$/, 'y'], [/iest$/, 'y'],
      [/eth$/, 'e'], [/eth$/, ''], [/est$/, 'e'], [/est$/, ''], [/edst$/, 'e'], [/edst$/, ''],
      [/ed$/, 'e'], [/ed$/, ''], [/ing$/, 'e'], [/ing$/, ''], [/es$/, ''], [/s$/, ''],
      [/ly$/, ''], [/ness$/, ''], [/(.)\1(ed|ing|eth|est)$/, '$1'],
    ];
    for (const [re, rep] of rules) if (re.test(w)) out.push(w.replace(re, rep));
    return [...new Set(out)].filter((x) => x.length > 1 || x === 'a');
  }

  dict(word) {
    for (const cand of TskDb.headwordCandidates(word)) {
      const r = this._all('SELECT word, html FROM dict1828 WHERE word = ?', [cand])[0];
      if (r) return { query: word, headword: r.word, html: r.html };
    }
    return { query: word, headword: null, html: null };
  }

  // ---------- v3: Nave's Topical Bible ----------
  naveForVerse(verseId) {
    return this._all(
      `SELECT t.id, t.subject, t.refs FROM nave_index i JOIN nave_topics t ON t.id = i.topic_id
        WHERE i.verse_id = ? ORDER BY t.subject COLLATE NOCASE`,
      [verseId]
    );
  }

  /**
   * When a word is not in the KJV (or is typed in part), what is: KJV words containing or spelled like it,
   * with verse counts; the Hebrew/Greek words whose meaning includes it and how the KJV renders them;
   * and Nave's topics of that name. (1.7)
   */
  similar(q) {
    const w = String(q || '').toLowerCase().replace(/[^a-z' ]+/g, ' ').trim().split(/\s+/)[0] || '';
    if (w.length < 3) return { word: w, exact: 0, like: [], strongs: [], topics: [] };
    const exact = (this._all('SELECT n FROM vocab WHERE word = ?', [w])[0] || {}).n || 0;
    // words containing it ("anxious" -> nothing; "care" -> careful, careth, carefulness…)
    const like = this._all('SELECT word, n FROM vocab WHERE word LIKE ? AND word != ? ORDER BY n DESC LIMIT 12', [`%${w}%`, w]);
    // near spellings (one or two letters out), e.g. "sheperd" -> shepherd, "beleive" -> believe
    if (!exact && like.length < 4 && w.length >= 5) {
      const seen = new Set(like.map((r) => r.word));
      const cands = this._all('SELECT word, n FROM vocab WHERE length(word) BETWEEN ? AND ? AND (substr(word,1,1) = ? OR substr(word,2,1) = ?)', [w.length - 2, w.length + 2, w[0], w[1]]);
      const maxD = w.length >= 8 ? 2 : 1;
      const near = [];
      for (const r of cands) {
        if (r.word === w || seen.has(r.word)) continue;
        const d = TskDb.editDistance(w, r.word, maxD);
        if (d <= maxD) near.push({ ...r, d });
      }
      near.sort((a, b) => a.d - b.d || b.n - a.n);
      for (const r of near.slice(0, 12 - like.length)) like.push({ word: r.word, n: r.n });
    }
    // 1.7.11: KJV words that Webster's 1828 defines with this word ("careful: Full of care; anxious; solicitous")
    // (only when the word itself is not in the KJV: that is when the reader needs to know what the KJV calls it)
    const webster = exact ? [] : this.websterFor(w);
    return { word: w, exact, like, webster, strongs: [], topics: [] };
  }

  // KJV words whose Webster's 1828 entry gives `w` as a synonym at the start of a numbered sense: the sense's
  // first sentence, split at ; and , — "1. Full of care; anxious; solicitous." gives careful for "anxious".
  // Example quotations (their own paragraphs) are not read.
  websterFor(w) {
    const forms = TskDb.headwordCandidates(w).filter((f) => f.length >= 3);
    const rows = this._all(
      `SELECT d.word, d.html, v.n FROM dict1828 d JOIN vocab v ON v.word = d.word
        WHERE ${forms.map(() => 'lower(d.html) LIKE ?').join(' OR ')}`,
      forms.map((f) => `%${f}%`)
    );
    const want = new Set(forms);
    const out = [];
    const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();
    for (const r of rows) {
      const senses = [...r.html.matchAll(/<p><b>\d+\.<\/b>([\s\S]*?)<\/p>/g)].map((m) => strip(m[1]));
      for (const s of senses) {
        const lead = s.split(/\.(\s|$)/)[0];
        if (lead.split(/[;,]/).some((it) => want.has(it.trim().toLowerCase()))) {
          out.push({ word: r.word, n: r.n, sense: `${lead}.` });
          break;
        }
      }
    }
    return out.sort((a, b) => b.n - a.n).slice(0, 8);
  }

  static editDistance(a, b, max = 2) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  /**
   * Closest verses (1.7.15): when the exact words find nothing, the verses that have the most of them.
   * Rare words count for more than common ones ("lamp" more than "word"), words in the same order as typed
   * add a little, and a word spelled one or two letters off a KJV word is read as that word. Only the KJV
   * text is used: no word lists, no guesses about meaning.
   *   "thy word is a lamp to my feet" -> Psalm 119:105
   */
  closest(query, scope, limit = 10) {
    const q = String(query || '').replace(/\b[HGhg]\d{1,4}[a-z]?\b/g, ' ');
    const typed = (q.toLowerCase().match(/[a-z][a-z']*/g) || []).map((t) => t.replace(/'s$/, '').replace(/'/g, '')).filter(Boolean);
    const N = this.loc.length - 1;
    const lookup = (w) => (this._all('SELECT n FROM vocab WHERE word = ?', [w])[0] || {}).n || 0;
    const fixed = [];
    const toks = [];
    const push = (w, n, t) => toks.push({ w, n, root: TskDb.root(w), stop: !n || TskDb.STOP.has(w), unknown: !n && t.length >= 3 && !TskDb.STOP.has(t) });
    for (const t of typed) {
      let w = t;
      let n = lookup(t);
      if (!n) {
        // another ending of a KJV word: fails -> fail, endures -> endure (the same word, so nothing is said)
        for (const c of TskDb.headwordCandidates(t).slice(1)) {
          const cn = c.length >= 3 ? lookup(c) : 0;
          if (cn) { w = c; n = cn; break; }
        }
      }
      if (!n && t.length >= 5) {
        // two KJV words written as one: forever -> for ever, everything -> every thing
        let split = null;
        for (let i = 2; i <= t.length - 2 && !split; i++) {
          const x = t.slice(0, i), y = t.slice(i);
          const xn = lookup(x), yn = xn && lookup(y);
          if (xn && yn) split = [[x, xn], [y, yn]];
        }
        // ...unless the KJV spells it a letter differently as one word: steadfast -> stedfast, not "stead fast"
        if (split) {
          const near = this._all('SELECT word, n FROM vocab WHERE length(word) BETWEEN ? AND ? AND substr(word,1,1) = ?', [t.length - 1, t.length + 1, t[0]])
            .filter((r) => TskDb.editDistance(t, r.word, 1) <= 1).sort((x, y) => y.n - x.n)[0];
          if (near) {
            fixed.push({ from: t, to: near.word });
            push(near.word, near.n, t);
            continue;
          }
          fixed.push({ from: t, to: `${split[0][0]} ${split[1][0]}` });
          for (const [x, xn] of split) push(x, xn, x);
          continue;
        }
      }
      if (!n && t.length >= 4 && !TskDb.STOP.has(t)) {
        // not a KJV word: the KJV word Webster's 1828 defines with it, as the not-in-the-KJV help shows
        // ("anxious" -> careful: "Full of care; anxious; solicitous"), so "be anxious for nothing" finds Philippians 4:6
        const ws = this.websterFor(t)[0];
        if (ws) {
          fixed.push({ from: t, to: ws.word, webster: ws.sense });
          w = ws.word;
          n = ws.n;
        }
      }
      if (!n && t.length >= 4 && !this.dict(t).headword) {
        // a typing slip (a real word such as "worry", found in Webster's 1828, is not one): the nearest KJV spelling, most used first
        const maxD = t.length >= 8 ? 2 : 1;
        const cands = this._all('SELECT word, n FROM vocab WHERE length(word) BETWEEN ? AND ? AND (substr(word,1,1) = ? OR substr(word,2,1) = ?)', [t.length - maxD, t.length + maxD, t[0], t[1]]);
        let best = null;
        for (const r of cands) {
          const d = TskDb.editDistance(t, r.word, maxD);
          if (d <= maxD && (!best || d < best.d || (d === best.d && r.n > best.n))) best = { ...r, d };
        }
        if (best) {
          if (TskDb.root(best.word) !== TskDb.root(t)) fixed.push({ from: t, to: best.word });
          w = best.word;
          n = best.n;
        }
      }
      push(w, n, t);
    }
    const content = toks.filter((t) => !t.stop);
    const empty = { results: [], fixed, words: [] };
    if (content.length < 2) return empty;
    // weight: rarer words tell more (lamp 13 verses, unto 7,380)
    for (const t of toks) t.wt = t.n ? (t.stop ? 0.15 : Math.log(N / t.n)) : 0;
    // a word typed twice ("cares ... cares") counts once
    const total = [...new Map(content.map((t) => [t.root, t.wt])).values()].reduce((s, x) => s + x, 0);
    // Strong's: the Hebrew or Greek words the KJV gives as this word ("love": G26 agape, which it also gives as
    // charity), kept only where the KJV uses this word for it in at least 40% of its verses
    const links = new Map(); // strongs id -> [token, entry]
    for (const t of content) {
      const ids = [...(this._kjvDefIndex().get(t.root) || [])];
      if (!ids.length) continue;
      try {
        const got = this._all(
          `SELECT w.strongs AS id, COUNT(DISTINCT w.verse_id) AS n FROM words w
            WHERE w.strongs IN (${ids.map(() => '?').join(',')}) AND w.verse_id IN (SELECT docid FROM fts_kjv WHERE fts_kjv MATCH ?)
            GROUP BY w.strongs`, [...ids, t.w]);
        for (const g of got) {
          const e = this._all('SELECT id, lemma, xlit, kjv_def, derivation, verses FROM strongs WHERE id = ?', [g.id])[0];
          if (e && g.n >= 2 && e.verses <= 2500 && g.n / Math.max(1, e.verses) >= 0.4 && !links.has(g.id)) links.set(g.id, [t, e]);
        }
      } catch {
        /* no Strong's link for this word */
      }
    }

    // candidates: verses with any of the rarest few words (FTS porter stemming finds loved/loveth too)
    const rare = [...new Map(content.map((t) => [t.w, t])).values()].sort((a, b) => a.n - b.n);
    const conds = [];
    const params = [];
    if (scope === 'OT') conds.push('v.book <= 39');
    else if (scope === 'NT') conds.push('v.book >= 40');
    else if (Number(scope) > 0) {
      conds.push('v.book = ?');
      params.push(Number(scope));
    }
    let rows = [];
    for (const k of [Math.min(5, rare.length), Math.min(3, rare.length), 2]) {
      const match = rare.slice(0, k).map((t) => t.w).join(' OR ');
      const where = ['fts_kjv MATCH ?', ...conds].join(' AND ');
      const n = this._all(`SELECT COUNT(*) AS n FROM fts_kjv f JOIN verses v ON v.id = f.docid WHERE ${where}`, [match, ...params])[0].n;
      if (n > 6000 && k > 2) continue; // too many to score quickly: narrow to the rarer words
      rows = this._all(`SELECT v.id, v.kjv AS text FROM fts_kjv f JOIN verses v ON v.id = f.docid WHERE ${where}`, [match, ...params]);
      break;
    }

    const verseStrongs = new Map(); // verse id -> Strong's ids among the links
    if (links.size && rows.length) {
      const want = new Set(rows.map((r) => r.id));
      const ids = [...links.keys()];
      for (const w of this._all(`SELECT DISTINCT verse_id AS v, strongs AS s FROM words WHERE strongs IN (${ids.map(() => '?').join(',')})`, ids)) {
        if (!want.has(w.v)) continue;
        if (!verseStrongs.has(w.v)) verseStrongs.set(w.v, []);
        verseStrongs.get(w.v).push(w.s);
      }
    }
    const scored = [];
    for (const r of rows) {
      const raw = (r.text.toLowerCase().match(/[a-z][a-z']*/g) || []).map((x) => x.replace(/'s$/, '').replace(/'/g, ''));
      const exactSet = new Set(raw);
      const vt = raw.map((x) => TskDb.root(x));
      const at = new Map();
      vt.forEach((x, i) => { if (!at.has(x)) at.set(x, []); at.get(x).push(i); });
      let got = 0;
      const seen = new Set();
      const via = [];
      const vs = verseStrongs.get(r.id) || [];
      for (const t of content) {
        if (seen.has(t.root)) continue;
        seen.add(t.root);
        if (at.has(t.root)) got += exactSet.has(t.w) ? t.wt : 0.8 * t.wt;
        else {
          // the same Hebrew/Greek word the KJV gives as this word elsewhere counts nearly as much
          const s = vs.find((id) => links.get(id)[0] === t);
          if (s) {
            got += 0.85 * t.wt;
            const e = links.get(s)[1];
            via.push({ word: t.w, strongs: e.id, lemma: e.lemma, xlit: e.xlit, derivation: e.derivation, kjv: String(e.kjv_def || '').replace(/[.\s]+$/, '') });
          }
        }
      }
      const cover = got / total;
      if (cover < 0.5) continue;
      // words next to each other as typed ("lamp ... my feet"), allowing one word between
      let order = 0;
      for (let i = 1; i < toks.length; i++) {
        const a = at.get(toks[i - 1].root);
        const b = at.get(toks[i].root);
        if (a && b && a.some((p) => b.some((q2) => q2 > p && q2 - p <= 2))) order += (toks[i - 1].wt + toks[i].wt) / 2;
      }
      const score = cover + (0.4 * order) / total - vt.length / 4000; // a shorter verse wins a tie
      scored.push({ id: r.id, text: r.text, score, cover, via });
    }
    scored.sort((a, b) => b.score - a.score || a.id - b.id);
    const results = scored.slice(0, limit).map((r) => ({ id: r.id, text: r.text, label: this.fullLabel(r.id), cover: Math.round(r.cover * 100), via: r.via }));
    return { results, fixed, words: [...new Set(content.map((t) => t.w))] }; // the words to highlight
  }

  // word root -> Strong's ids whose KJV renderings (Strong's own list) include that word; built once
  _kjvDefIndex() {
    if (this._kdi) return this._kdi;
    const m = new Map();
    for (const r of this._all("SELECT id, kjv_def FROM strongs WHERE kjv_def IS NOT NULL AND kjv_def != ''")) {
      for (const w of String(r.kjv_def).toLowerCase().match(/[a-z]+/g) || []) {
        if (w.length < 3 || TskDb.STOP.has(w)) continue;
        const k = TskDb.root(w);
        if (!m.has(k)) m.set(k, new Set());
        m.get(k).add(r.id);
      }
    }
    this._kdi = m;
    return m;
  }

  // a word's plain root, so loved / loveth / loves match love
  static root(w) {
    w = String(w || '').toLowerCase();
    if (w.length <= 3) return w;
    return w.replace(/(ieth|ied|ies)$/, 'y').replace(/(eth|est|edst|ed|ing|es|s)$/, '').replace(/(.)\1$/, '$1').replace(/e$/, '') || w;
  }

  naveSearch(q, limit = 60) {
    q = String(q || '').trim();
    if (!q) return [];
    return this._all(
      `SELECT id, subject, refs, CASE WHEN subject LIKE ? THEN 0 ELSE 1 END AS rank
         FROM nave_topics WHERE subject LIKE ? ORDER BY rank, subject COLLATE NOCASE LIMIT ?`,
      [`${q}%`, `%${q}%`, limit]
    );
  }

  naveTopic(id) {
    const t = this._all('SELECT id, subject, section, refs FROM nave_topics WHERE id = ?', [id])[0];
    if (!t) return null;
    const lines = this._all('SELECT depth, text, refs FROM nave_lines WHERE topic_id = ? ORDER BY ord', [id]).map((l) => ({
      depth: l.depth,
      text: l.text,
      refs: JSON.parse(l.refs).map(([s, e]) => ({ start: s, end: e, label: this.label(s, e) })),
    }));
    return { ...t, lines };
  }

  _hasTable(name) {
    if (!this._tables) this._tables = new Set(this._all("SELECT name FROM sqlite_master WHERE type IN ('table','view')").map((r) => r.name));
    return this._tables.has(name);
  }

  // ---------- v3.3: Hitchcock's Bible names ----------
  /** Meanings for any Bible names among the given words (keys ignore case and hyphens). */
  names(words) {
    if (!this._hasTable('names') || !words || !words.length) return [];
    const keys = [...new Set(words.map((w) => String(w).toLowerCase().replace(/[^a-z]/g, '')).filter((w) => w.length > 1))];
    if (!keys.length) return [];
    const ph = keys.map(() => '?').join(',');
    return this._all(`SELECT name AS key, display, meaning FROM names WHERE name IN (${ph})`, keys);
  }

  // ---------- v3.4: Bible places (maps) ----------
  /** Places mentioned in a chapter, each with the verse numbers that mention it. */
  placesForChapter(book, ch) {
    if (!this._hasTable('places')) return [];
    const rows = this._all(
      `SELECT p.id, p.name, p.lon, p.lat, p.type, p.kind, p.score, p.verses AS total, v.id AS vid, v.vs
         FROM verses v JOIN place_verses pv ON pv.verse_id = v.id JOIN places p ON p.id = pv.place_id
        WHERE v.book = ? AND v.ch = ? ORDER BY v.vs`,
      [book, ch]
    );
    const by = new Map();
    for (const r of rows) {
      if (!by.has(r.id)) by.set(r.id, { id: r.id, name: r.name, lon: r.lon, lat: r.lat, type: r.type, kind: r.kind, score: r.score, total: r.total, verseIds: [], vss: [] });
      const p = by.get(r.id);
      p.verseIds.push(r.vid);
      p.vss.push(r.vs);
    }
    return [...by.values()];
  }

  placeDetail(id, limit = 300) {
    if (!this._hasTable('places')) return null;
    const p = this._all('SELECT id, name, lon, lat, type, kind, score, verses AS total FROM places WHERE id = ?', [id])[0];
    if (!p) return null;
    const verses = this._all(
      `SELECT v.id, v.kjv AS text FROM place_verses pv JOIN verses v ON v.id = pv.verse_id WHERE pv.place_id = ? ORDER BY v.id LIMIT ?`,
      [id, limit]
    ).map((r) => ({ ...r, label: this.fullLabel(r.id) }));
    return { ...p, verses };
  }

  // ---------- v3.4: cross-reference map ----------
  /**
   * Graph around a verse: ring 1 = its TSK references (grouped by key word), ring 2 = verses that
   * several ring-1 verses point to (where the references converge).
   */
  xrefGraph(verseId, maxRing1 = 36, maxRing2 = 24) {
    const groups = this._all(
      `SELECT g.sort, g.kjv_anchor AS anchor, t.start_id AS s, t.end_id AS e
         FROM xgroups g JOIN xtargets t ON t.group_id = g.id WHERE g.verse_id = ? ORDER BY g.sort, t.ord`,
      [verseId]
    );
    const ring1 = [];
    const seen = new Set([verseId]);
    for (const r of groups) {
      if (seen.has(r.s) || ring1.length >= maxRing1) continue;
      seen.add(r.s);
      ring1.push({ id: r.s, end: r.e, group: r.sort, anchor: r.anchor, label: this.label(r.s, r.e) });
    }
    const conv = new Map(); // verse -> set of ring-1 parents
    for (const n of ring1) {
      const targets = this._all(
        `SELECT DISTINCT t.start_id AS s FROM xgroups g JOIN xtargets t ON t.group_id = g.id WHERE g.verse_id = ?`,
        [n.id]
      );
      for (const t of targets) {
        if (seen.has(t.s)) continue;
        if (!conv.has(t.s)) conv.set(t.s, new Set());
        conv.get(t.s).add(n.id);
      }
    }
    const ring2 = [...conv.entries()]
      .filter(([, ps]) => ps.size >= 2)
      .sort((a, b) => b[1].size - a[1].size || a[0] - b[0])
      .slice(0, maxRing2)
      .map(([id, ps]) => ({ id, end: id, parents: [...ps], label: this.label(id) }));
    const keywords = [...new Map(groups.map((g) => [g.sort, g.anchor])).entries()].map(([sort, anchor]) => ({ sort, anchor }));
    return { center: { id: verseId, label: this.label(verseId) }, keywords, ring1, ring2, total: groups.length };
  }

  // ------------------------------------------------------------------ 3.7: devotional, parallels, people, timeline
  /** Spurgeon's Morning and Evening for a day ('MM-DD'). */
  devotional(day) {
    if (!this._hasTable('devotional')) return [];
    return this._all('SELECT period, ref, verse_id AS verseId, headline, body FROM devotional WHERE day = ? ORDER BY period DESC', [day]);
  }

  /** Parallel passages for a verse: Gospel parallels, Old Testament quotations, parallel accounts. */
  parallels(verseId) {
    if (!this._hasTable('par_groups')) return [];
    const groups = this._all(
      'SELECT DISTINCT g.gid, g.kind FROM par_verse pv JOIN par_groups g ON g.gid = pv.gid WHERE pv.verse_id = ? ORDER BY g.gid',
      [verseId]
    );
    return groups.map((g) => {
      const members = this._all('SELECT start_id AS s, end_id AS e, label, lang FROM par_members WHERE gid = ? ORDER BY rowid', [g.gid]);
      return {
        gid: g.gid,
        kind: g.kind,
        members: members.map((m) => ({
          ...m,
          self: m.s <= verseId && m.e >= verseId,
          text: this._all('SELECT kjv FROM verses WHERE id BETWEEN ? AND ? ORDER BY id', [m.s, m.e]).map((r) => r.kjv).join(' '),
        })),
      };
    });
  }

  /** 1.7.5 Old Testament in the New: every Old Testament passage the New Testament quotes (UBS "quote" groups). */
  quotations() {
    if (this._quotations) return this._quotations;
    if (!this._hasTable('par_groups')) return [];
    const text = (s, e) => this._all('SELECT kjv FROM verses WHERE id BETWEEN ? AND ? ORDER BY id', [s, e]).map((r) => r.kjv).join(' ');
    const groups = this._all("SELECT gid FROM par_groups WHERE kind = 'quote' ORDER BY gid");
    const out = [];
    for (const { gid } of groups) {
      const members = this._all('SELECT start_id AS s, end_id AS e, label, lang FROM par_members WHERE gid = ? ORDER BY rowid', [gid]);
      const ot = members.filter((m) => m.lang === 'H').map((m) => ({ ...m, text: text(m.s, m.e) }));
      const nt = members.filter((m) => m.lang !== 'H').map((m) => ({ ...m, text: text(m.s, m.e) }));
      if (ot.length && nt.length) out.push({ gid, ot, nt });
    }
    out.sort((a, b) => a.ot[0].s - b.ot[0].s);
    this._quotations = out;
    return out;
  }

  /** Which verses in a chapter have parallels or quotations (for margin marks). */
  parallelsInChapter(book, ch) {
    if (!this._hasTable('par_groups')) return [];
    return this._all(
      `SELECT pv.verse_id AS id, GROUP_CONCAT(DISTINCT g.kind) AS kinds FROM par_verse pv JOIN par_groups g ON g.gid = pv.gid
         JOIN verses v ON v.id = pv.verse_id WHERE v.book = ? AND v.ch = ? GROUP BY pv.verse_id`,
      [book, ch]
    );
  }

  /** A passage that may span chapters: full text of each verse (for side-by-side parallels). */
  passageVerses(startId, endId, pad = 0) {
    const s = Math.max(1, startId - pad), e = endId + pad;
    return this._all('SELECT id, ch, vs, kjv AS text FROM verses WHERE id BETWEEN ? AND ? ORDER BY id', [s, e]).map((r) => ({
      ...r,
      inRange: r.id >= startId && r.id <= endId,
    }));
  }

  peopleInVerse(verseId) {
    if (!this._hasTable('people')) return [];
    return this._all(
      `SELECT p.pid, p.name, p.note, p.verses FROM person_verse pv JOIN people p ON p.pid = pv.pid WHERE pv.verse_id = ?
        ORDER BY p.verses DESC`,
      [verseId]
    );
  }

  /** A person with their immediate family (each link with the verse that states it). */
  person(pid) {
    const p = this._all('SELECT pid, name, sex, tribe, note, verses, first_verse AS firstVerse FROM people WHERE pid = ?', [pid])[0];
    if (!p) return null;
    // read each relationship from both sides: BibleData sometimes records a marriage or a birth only
    // from the other person's side ("Leah, wife of Jacob")
    const INV = { son: 'father', daughter: 'father', father: 'son', mother: 'son', husband: 'wife', wife: 'husband',
      concubine: 'concubinator', concubinator: 'concubine', brother: 'brother', sister: 'brother', 'half-brother': 'half-brother',
      'half-sister': 'half-brother', 'son (as was supposed)': 'father (as was supposed)', 'father (as was supposed)': 'son (as was supposed)' };
    const rel = this._all(
      `SELECT r.rel, r.p2 AS pid, r.category, r.verse_id AS verseId, q.name, q.note, q.sex, q.verses
         FROM relations r JOIN people q ON q.pid = r.p2 WHERE r.p1 = ?`,
      [pid]
    ).concat(this._all(
      `SELECT r.rel AS orel, r.p1 AS pid, r.category, r.verse_id AS verseId, q.name, q.note, q.sex, q.verses
         FROM relations r JOIN people q ON q.pid = r.p1 WHERE r.p2 = ?`,
      [pid]
    ).map((r) => ({ ...r, rel: INV[r.orel] || r.orel })));
    const pick = (types) => {
      const seen = new Map();
      for (const r of rel.filter((x) => types.includes(x.rel))) {
        const prev = seen.get(r.pid);
        if (!prev || (prev.category !== 'explicit' && r.category === 'explicit')) seen.set(r.pid, { ...r, ref: r.verseId ? this.label(r.verseId) : '' });
      }
      return [...seen.values()];
    };
    const parents = pick(['son', 'daughter', 'son (as was supposed)']).map((x) => ({ ...x, supposed: /supposed/.test(x.rel) }));
    const children = pick(['father', 'mother', 'father (as was supposed)']);
    // a concubine is named as such only where the text says so; an inferred one is shown as the other parent
    const spouses = pick(['husband', 'wife', 'concubine', 'concubinator']).map((x) =>
      /concubin/.test(x.rel) && x.category !== 'explicit' ? { ...x, coparent: true } : x);
    const siblings = pick(['brother', 'sister', 'half-brother', 'half-sister']);
    // the other parent of their children, where no marriage is recorded (e.g. Leah and Rachel for Jacob)
    const spouseIds = new Set(spouses.map((x) => x.pid));
    for (const c of children) {
      for (const op of this.person_parents(c.pid)) {
        if (op.pid === pid || spouseIds.has(op.pid)) continue;
        spouseIds.add(op.pid);
        spouses.push({ ...op, rel: 'co-parent', coparent: true, ref: op.verseId ? this.label(op.verseId) : '' });
      }
    }
    // siblings implied by a shared parent
    const known = new Set([pid, ...siblings.map((s) => s.pid)]);
    for (const par of parents) {
      for (const c of this._all(
        `SELECT r.p2 AS pid, q.name, q.note, q.sex, q.verses FROM relations r JOIN people q ON q.pid = r.p2
          WHERE r.p1 = ? AND r.rel IN ('father','mother')`,
        [par.pid]
      )) {
        if (!known.has(c.pid)) {
          known.add(c.pid);
          siblings.push({ ...c, rel: c.sex === 'female' ? 'sister' : 'brother', ref: '' });
        }
      }
    }
    const aka = this._hasTable('person_names')
      ? this._all('SELECT DISTINCT name FROM person_names WHERE pid = ? AND name <> ? ORDER BY name', [pid, p.name]).map((r) => r.name)
      : [];
    return { ...p, aka, firstRef: p.firstVerse ? this.label(p.firstVerse) : '', parents, children, spouses, siblings };
  }

  person_parents(pid) {
    return this._all(
      `SELECT q.pid, q.name, q.note, q.sex, q.verses, r.verse_id AS verseId FROM relations r JOIN people q ON q.pid = r.p2
        WHERE r.p1 = ? AND r.rel IN ('son','daughter')
       UNION SELECT q.pid, q.name, q.note, q.sex, q.verses, r.verse_id FROM relations r JOIN people q ON q.pid = r.p1
        WHERE r.p2 = ? AND r.rel IN ('father','mother')`,
      [pid, pid]
    );
  }

  /** The line of descent from a person back to an ancestor (default Adam), shortest path through parents. */
  personLine(pid, target = 'Adam_1') {
    const prev = new Map([[pid, null]]);
    let frontier = [pid];
    while (frontier.length && !prev.has(target)) {
      const next = [];
      for (const id of frontier) {
        for (const r of this._all(
          `SELECT p2 FROM relations WHERE p1 = ? AND rel IN ('son','daughter','son (as was supposed)') ORDER BY category = 'explicit' DESC`,
          [id]
        )) {
          if (!prev.has(r.p2)) {
            prev.set(r.p2, id);
            next.push(r.p2);
          }
        }
      }
      frontier = next;
    }
    if (!prev.has(target)) return [];
    const path = [];
    for (let id = target; id; id = prev.get(id)) path.push(id);
    return path.reverse().map((id) => this._all('SELECT pid, name, note FROM people WHERE pid = ?', [id])[0]);
  }

  personVerses(pid, limit = 400) {
    const ids = this._all('SELECT verse_id AS id FROM person_verse WHERE pid = ? ORDER BY verse_id LIMIT ?', [pid, limit]).map((r) => r.id);
    return ids.length ? this.versesByIds(ids) : [];
  }

  personSearch(q, limit = 40) {
    if (!this._hasTable('people')) return [];
    if (!this._hasTable('person_names')) {
      return this._all('SELECT pid, name, note, verses FROM people WHERE name LIKE ? ORDER BY name = ? DESC, verses DESC LIMIT ?', [`${q}%`, q, limit]);
    }
    // any name the Bible uses for the person: "Paul" finds Saul of Tarsus, "Peter" finds Simon
    return this._all(
      `SELECT p.pid, p.name, p.note, p.verses, MIN(n.name) AS alias, MAX(n.name = ? COLLATE NOCASE) AS exact
         FROM person_names n JOIN people p ON p.pid = n.pid WHERE n.name LIKE ? GROUP BY p.pid
        ORDER BY exact DESC, p.verses DESC LIMIT ?`,
      [q, `${q}%`, limit]
    ).map((r) => ({ ...r, name: r.alias && r.alias.toLowerCase() !== r.name.toLowerCase() && r.alias.toLowerCase().startsWith(q.toLowerCase()) ? `${r.alias} (${r.name})` : r.name }));
  }

  timeline() {
    if (!this._hasTable('events')) return [];
    return this._all('SELECT eid, title, year, date_label AS date, sort, first_verse AS verseId, label, nverses FROM events ORDER BY sort');
  }

  eventsForChapter(book, ch) {
    if (!this._hasTable('events')) return [];
    return this._all(
      `SELECT DISTINCT e.eid, e.title, e.year, e.date_label AS date, e.sort FROM event_verse ev JOIN events e ON e.eid = ev.eid
         JOIN verses v ON v.id = ev.verse_id WHERE v.book = ? AND v.ch = ? ORDER BY e.sort`,
      [book, ch]
    );
  }

  eventVerses(eid) {
    const ids = this._all('SELECT verse_id AS id FROM event_verse WHERE eid = ? ORDER BY verse_id', [eid]).map((r) => r.id);
    // collapse consecutive verses into passages
    const out = [];
    for (const id of ids) {
      const last = out[out.length - 1];
      if (last && id === last.e + 1) last.e = id;
      else out.push({ s: id, e: id });
    }
    return out.map((r) => ({ ...r, label: this.label(r.s, r.e) }));
  }
}

// common words that say little on their own (closest-verse search counts them only for word order)
TskDb.STOP = new Set(('the a an and of to in that for is be it he she they them his her their which with as by but not ' +
  'this was were shall will i me my you your our we us all from upon on at so or are have hath had unto thee thou thy ye ' +
  'there then when what who whom also even o do does did may might having being let can could would should must ' +
  'been am shalt wilt hast doth dost him about').split(' '));

module.exports = { TskDb };
