// ==UserScript==
// @name         X → Notion Saver
// @namespace    https://github.com/na3shkw/x-save-notion-userscript
// @version      0.3.0
// @description  X のポストを Notion に保存するユーザースクリプト
// @author       na3shkw
// @updateURL    https://github.com/na3shkw/x-save-notion-userscript/releases/latest/download/x-save-notion.user.js
// @downloadURL  https://github.com/na3shkw/x-save-notion-userscript/releases/latest/download/x-save-notion.user.js
// @match        https://x.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=x.com
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      api.notion.com
// @connect      pbs.twimg.com
// @connect      video.twimg.com
// @connect      t.co
// @run-at       document-idle
// ==/UserScript==

'use strict';

// ============================================================
// SECTION 1: CONFIG
// ============================================================

const LS = {
  TOKEN: 'nx_saver_token',
  DS_ID: 'nx_saver_ds_id',
  DEBUG: 'nx_saver_debug',
};

const CONFIG = {
  get NOTION_TOKEN() {
    return GM_getValue(LS.TOKEN, '');
  },
  get DATA_SOURCE_ID() {
    return GM_getValue(LS.DS_ID, '');
  },
  get DEBUG() {
    return GM_getValue(LS.DEBUG, false);
  },
  NOTION_VERSION: '2025-09-03',
  NOTION_API_BASE: 'https://api.notion.com/v1',
};

function isConfigured() {
  return CONFIG.NOTION_TOKEN.length > 0 && CONFIG.DATA_SOURCE_ID.length > 0;
}

function showSettingsModal() {
  const existing = document.getElementById('nx-settings-modal');
  if (existing) {
    existing.remove();
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = 'nx-settings-modal';
  overlay.style.cssText = [
    'position:fixed',
    'inset:0',
    'background:rgba(0,0,0,.6)',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'z-index:99999',
    'font-family:sans-serif',
  ].join(';');

  // XSS リスク回避のためユーザーデータを innerHTML に埋め込まず、DOM 挿入後に .value で設定する
  overlay.innerHTML = `
    <div style="background:#fff;border-radius:12px;padding:28px 32px;width:420px;max-width:90vw;box-shadow:0 8px 32px rgba(0,0,0,.3)">
      <h2 style="margin:0 0 20px;font-size:16px;font-weight:700">X → Notion Saver 設定</h2>
      <label style="display:block;font-size:13px;margin-bottom:4px">Notion Token</label>
      <input id="nx-token-input" type="password" placeholder="secret_..."
        style="width:100%;box-sizing:border-box;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;margin-bottom:14px">
      <label style="display:block;font-size:13px;margin-bottom:4px">Datasource ID</label>
      <input id="nx-dbid-input" type="text" placeholder="32桁のID"
        style="width:100%;box-sizing:border-box;padding:8px;border:1px solid #ccc;border-radius:6px;font-size:13px;margin-bottom:14px">
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:6px;cursor:pointer">
        <input id="nx-debug-input" type="checkbox">
        DEBUGログを有効にする
      </label>
      <p id="nx-settings-error" style="margin:0 0 14px;font-size:12px;color:#f4212e;min-height:16px"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button id="nx-cancel-btn"
          style="padding:8px 16px;border:1px solid #ccc;background:#fff;border-radius:6px;cursor:pointer;font-size:13px">
          キャンセル
        </button>
        <button id="nx-save-btn"
          style="padding:8px 16px;border:none;background:#000;color:#fff;border-radius:6px;cursor:pointer;font-size:13px">
          保存
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const tokenInput = document.getElementById('nx-token-input');
  const dbidInput = document.getElementById('nx-dbid-input');
  const debugInput = document.getElementById('nx-debug-input');
  const errorEl = document.getElementById('nx-settings-error');
  const saveBtn = document.getElementById('nx-save-btn');
  const cancelBtn = document.getElementById('nx-cancel-btn');

  tokenInput.value = GM_getValue(LS.TOKEN, '');
  dbidInput.value = GM_getValue(LS.DS_ID, '');
  debugInput.checked = GM_getValue(LS.DEBUG, false);

  saveBtn.addEventListener('click', () => {
    const token = tokenInput.value.trim();
    const dbId = dbidInput.value.trim();
    if (!token || !dbId) {
      errorEl.textContent = 'Token と Database ID の両方を入力してください';
      return;
    }
    errorEl.textContent = '';
    GM_setValue(LS.TOKEN, token);
    GM_setValue(LS.DS_ID, dbId);
    GM_setValue(LS.DEBUG, debugInput.checked);
    overlay.remove();
    state.savedPages.clear();
    state.ready = false;
    init();
  });

  cancelBtn.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// コンソールから手動で設定を開けるようにする (unsafeWindow = ページの実際の window)
unsafeWindow.notionSaverSettings = showSettingsModal;

// ============================================================
// SECTION 2: STATE
// ============================================================

const state = {
  /** ポスト ID → 保存先 Notion ページの URL */
  savedPages: new Map(),
  ready: false,
};

// ============================================================
// UTILITIES
// ============================================================

const log = {
  debug: (...args) => {
    if (CONFIG.DEBUG) console.log('[X→Notion]', ...args);
  },
  info: (...args) => console.info('[X→Notion]', ...args),
  warn: (...args) => console.warn('[X→Notion]', ...args),
  error: (...args) => console.error('[X→Notion]', ...args),
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function showToast(message, type = 'info') {
  const bg =
    type === 'error' ? '#f4212e' : type === 'warn' ? '#f59e0b' : '#1d9bf0';
  const toast = document.createElement('div');
  toast.style.cssText = [
    'position:fixed',
    'bottom:24px',
    'right:24px',
    'padding:12px 18px',
    `background:${bg}`,
    'color:#fff',
    'border-radius:8px',
    'font-size:13px',
    'font-family:sans-serif',
    'z-index:99999',
    'box-shadow:0 4px 16px rgba(0,0,0,.25)',
    'max-width:320px',
    'word-break:break-word',
    'pointer-events:none',
    'transition:opacity .3s',
  ].join(';');
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ============================================================
// SECTION 3: NOTION API CLIENT
// ============================================================

/**
 * GM_xmlhttpRequest を Promise でラップした Notion API 汎用リクエスター。
 * 429 は 1 秒待ちで 1 回リトライ。
 */
function gmFetch(method, path, body, _retried = false) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method,
      url: CONFIG.NOTION_API_BASE + path,
      headers: {
        Authorization: `Bearer ${CONFIG.NOTION_TOKEN}`,
        'Notion-Version': CONFIG.NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      data: body !== undefined ? JSON.stringify(body) : undefined,
      onload: async (res) => {
        if (res.status === 429 && !_retried) {
          await sleep(1000);
          try {
            resolve(await gmFetch(method, path, body, true));
          } catch (e) {
            reject(e);
          }
          return;
        }
        if (res.status < 200 || res.status >= 300) {
          reject({
            status: res.status,
            message: res.statusText,
            body: res.responseText,
          });
          return;
        }
        try {
          resolve(JSON.parse(res.responseText));
        } catch {
          resolve(res.responseText);
        }
      },
      onerror: (err) =>
        reject({ status: 0, message: 'Network error', raw: err }),
    });
  });
}

/** pbs.twimg.com など外部 URL からバイナリを ArrayBuffer で取得。 */
function gmFetchBinary(url) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      responseType: 'arraybuffer',
      onload: (res) => {
        if (res.status === 200) resolve(res.response);
        else reject({ status: res.status, url });
      },
      onerror: (err) =>
        reject({ status: 0, message: 'Binary fetch failed', url, raw: err }),
    });
  });
}

/** t.co URL をリダイレクト追跡して最終 URL を返す。失敗時は元 URL をそのまま返す。 */
function resolveTcoUrl(url) {
  return new Promise((resolve) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout: 8000,
      onload: (res) => {
        log.debug(
          't.co resolve:',
          url,
          '→ finalUrl:',
          res.finalUrl,
          'status:',
          res.status,
        );
        // finalUrl がリダイレクト先を指している場合はそれを使う
        if (res.finalUrl && !res.finalUrl.startsWith('https://t.co/')) {
          resolve(res.finalUrl);
          return;
        }
        // フォールバック: GM がリダイレクトを追跡しなかった場合、meta refresh を解析
        const meta = res.responseText?.match(
          /content=["']0;\s*url=([^"'\s>]+)/i,
        );
        if (meta?.[1]) {
          log.debug('t.co resolved via meta refresh:', meta[1]);
          resolve(meta[1]);
          return;
        }
        log.warn('t.co could not resolve:', url);
        resolve(url);
      },
      onerror: (err) => {
        log.debug('t.co resolve error:', url, err);
        resolve(url);
      },
      ontimeout: () => {
        log.debug('t.co resolve timeout:', url);
        resolve(url);
      },
    });
  });
}

/** テキスト中の t.co URL をすべて最終 URL に置換して返す。 */
async function resolveTcoUrlsInText(text) {
  const matches = [...new Set(text.match(/https:\/\/t\.co\/\w+/g) || [])];
  log.debug('t.co URLs in text:', matches);
  if (!matches.length) return text;
  const resolved = await Promise.all(matches.map(resolveTcoUrl));
  let result = text;
  for (let i = 0; i < matches.length; i++) {
    result = result.replaceAll(matches[i], resolved[i]);
  }
  return result;
}

/**
 * Notion DB クエリ。has_more の間ページネーションし、
 * すべての保存済みポストを [post ID, ページ URL][] で返す。
 */
async function notionQueryAllSavedPages() {
  const pages = [];
  let cursor;
  do {
    const body = {
      page_size: 100,
      filter: { property: 'ID', rich_text: { is_not_empty: true } },
    };
    if (cursor) body.start_cursor = cursor;
    const result = await gmFetch(
      'POST',
      `/data_sources/${CONFIG.DATA_SOURCE_ID}/query`,
      body,
    );
    for (const p of result.results) {
      const id = p.properties?.ID?.rich_text?.[0]?.plain_text;
      if (id) pages.push([id, p.url]);
    }
    cursor = result.has_more ? result.next_cursor : null;
  } while (cursor);
  return pages;
}

/** Notion DB に新規ページを作成し、{ id } を返す。children を指定するとページ作成時にブロックも追加する。 */
function notionCreatePage(properties, children) {
  const body = {
    parent: { type: 'data_source_id', data_source_id: CONFIG.DATA_SOURCE_ID },
    properties,
  };
  if (children?.length) body.children = children;
  return gmFetch('POST', '/pages', body);
}

/**
 * children が 1 リクエストの上限 (100 ブロック) を超えてもよいページ作成。
 * 分割する場合、ID プロパティは全ブロックの追記後に設定する。保存済みの判定は ID の有無で行うため、
 * 途中で失敗したりタブが閉じられたりしても、不完全なページが保存済みとして扱われることはない。
 */
async function notionCreatePageWithBlocks(properties, blocks) {
  const [first, ...rest] = chunkArray(blocks, NOTION_MAX_CHILDREN);
  if (!rest.length) return notionCreatePage(properties, first);

  const { ID, ...others } = properties;
  const page = await notionCreatePage(others, first);
  try {
    for (const children of rest)
      await gmFetch('PATCH', `/blocks/${page.id}/children`, { children });
    await gmFetch('PATCH', `/pages/${page.id}`, { properties: { ID } });
  } catch (err) {
    await trashIncompletePage(page);
    throw err;
  }
  return page;
}

/** 作成途中のページをゴミ箱に移す。1 回再試行し、それでも失敗したら残っていることを知らせる。 */
async function trashIncompletePage(page) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(2000);
    try {
      await gmFetch('PATCH', `/pages/${page.id}`, { in_trash: true });
      return;
    } catch (err) {
      log.warn('Failed to trash incomplete page:', page.url, err);
    }
  }
  showToast(
    '保存に失敗し、途中まで作成したページが Notion に残っています。手動で削除してください。',
    'error',
  );
}

function makeGmHandlers(resolve, reject) {
  return {
    onload: (res) => {
      if (res.status >= 200 && res.status < 300) {
        try {
          resolve(JSON.parse(res.responseText));
        } catch {
          resolve(res.responseText);
        }
      } else {
        reject({ status: res.status, body: res.responseText });
      }
    },
    onerror: (err) => reject({ status: 0, raw: err }),
  };
}

/**
 * POST /v1/file_uploads にバイナリを送り { id, upload_url, status } を返す。
 * status は "pending"。upload_url に PUT することで "uploaded" になる。
 */
function notionCreateFileUpload(filename, arrayBuffer, contentType) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'POST',
      url: `${CONFIG.NOTION_API_BASE}/file_uploads`,
      headers: {
        Authorization: `Bearer ${CONFIG.NOTION_TOKEN}`,
        'Notion-Version': CONFIG.NOTION_VERSION,
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
      data: arrayBuffer,
      ...makeGmHandlers(resolve, reject),
    });
  });
}

/**
 * upload_url (/.../send) に multipart/form-data で binary を POST し
 * ファイルのステータスを "uploaded" にする。Notion API エンドポイントのため認証ヘッダ必要。
 */
function notionCompleteFileUpload(
  uploadUrl,
  filename,
  arrayBuffer,
  contentType,
) {
  return new Promise((resolve, reject) => {
    const blob = new Blob([arrayBuffer], { type: contentType });
    const formData = new FormData();
    formData.append('file', blob, filename);

    GM_xmlhttpRequest({
      method: 'POST',
      url: uploadUrl,
      headers: {
        Authorization: `Bearer ${CONFIG.NOTION_TOKEN}`,
        'Notion-Version': CONFIG.NOTION_VERSION,
      },
      data: formData,
      ...makeGmHandlers(resolve, reject),
    });
  });
}

// ============================================================
// SECTION 4: DOM SCRAPERS
// ============================================================

// X は新旧 2 種類の画面を配信しており、DOM が大きく異なるため両方のセレクタを並べる。
//   旧: data-testid 属性が付いている
//   新: data-testid が一切なく、data-slot / data-engagement-action / data-article-part 等で判別する
const POST_SELECTOR = 'article';
const POST_TEXT_SELECTOR = '[data-testid="tweetText"], div[dir="auto"][lang]';
const QUOTE_FRAME_SELECTOR = '[data-slot="embedded-tweet-frame"]';
const ARTICLE_BODY_SELECTOR =
  '[data-testid="twitterArticleRichTextView"], [data-testid="longformRichTextComponent"], [data-article-part="body"]';
const ARTICLE_TITLE_SELECTOR =
  '[data-testid="twitter-article-title"], [data-article-part="title"]';

/**
 * article 直下（引用ポストの内側を除く）の要素を返す。
 * ネストした article と [data-testid="quoteTweet"] の子孫、
 * および記事 (長文) 本文の中身は除外する。
 */
function outerOnly(article, selector) {
  return Array.from(article.querySelectorAll(selector)).filter((el) => {
    let cur = el.parentElement;
    while (cur && cur !== article) {
      if (cur.matches(`${POST_SELECTOR}, [data-testid="quoteTweet"]`))
        return false;
      if (cur.matches(ARTICLE_BODY_SELECTOR)) return false;
      // 実際のX DOM: 引用カードは <div role="link"> (通常リンクは <a> なので div のみ対象)
      if (cur.tagName === 'DIV' && cur.getAttribute('role') === 'link')
        return false;
      cur = cur.parentElement;
    }
    return true;
  });
}

function extractTweetUrl(article) {
  // Primary: time 要素の最近接 <a href*="/status/"> から取得（タイムライン）
  for (const time of outerOnly(article, 'time[datetime]')) {
    const a = time.closest('a[href*="/status/"]');
    if (!a) continue;
    const href = a.getAttribute('href');
    if (!href) continue;
    if (href.startsWith('/')) return `https://x.com${href}`;
    if (/^https?:/.test(href))
      return href.replace('https://twitter.com', 'https://x.com');
  }

  // Fallback: 詳細画面では time が <a> で包まれない場合がある。
  // outer only な <a href="/username/status/ID"> を探す。
  for (const a of outerOnly(article, 'a[href*="/status/"]')) {
    const href = a.getAttribute('href');
    if (href && /^\/[^/]+\/status\/\d+/.test(href)) {
      return `https://x.com${href.match(/^(\/[^/]+\/status\/\d+)/)[1]}`;
    }
  }

  return null;
}

function extractDatetime(article) {
  const times = outerOnly(article, 'time[datetime]');
  if (times.length) return times[0].getAttribute('datetime');
  // 新画面には time 要素がないため、ポスト ID (Snowflake) に含まれる投稿時刻を使う
  const id = extractPostId(extractTweetUrl(article));
  return /^\d+$/.test(id ?? '') ? datetimeFromPostId(id) : null;
}

/** ID に時刻が含まれない 2010 年 11 月より前のポスト（連番の ID）では null を返す。 */
function datetimeFromPostId(id) {
  const FIRST_SNOWFLAKE_ID = 29700859247n;
  if (BigInt(id) < FIRST_SNOWFLAKE_ID) return null;
  const TWITTER_EPOCH_MS = 1288834974657n;
  return new Date(Number((BigInt(id) >> 22n) + TWITTER_EPOCH_MS)).toISOString();
}

function parseAuthorBlock(block) {
  let displayName = '';
  let username = '';
  for (const span of block.querySelectorAll('span')) {
    const t = span.textContent.trim();
    if (!t) continue;
    if (t.startsWith('@') && !username) username = t;
    else if (!displayName && !t.startsWith('@')) displayName = t;
  }
  if (!displayName) {
    const links = block.querySelectorAll('a');
    if (links[0]) displayName = links[0].textContent.trim();
    if (links[1] && !username) username = links[1].textContent.trim();
  }
  return { displayName, username };
}

function extractAuthor(article) {
  const blocks = outerOnly(article, '[data-testid="User-Name"]');
  if (blocks.length) return parseAuthorBlock(blocks[0]);
  const header = outerOnly(article, '[data-anchor-to-hovered-child]').find(
    (el) => el.querySelector('span[dir="ltr"]'),
  );
  return header ? parseNewAuthorBlock(header) : null;
}

/** 新画面の著者表示: 表示名は div[dir=auto]、ユーザー名は span[dir=ltr] に入っている。 */
function parseNewAuthorBlock(block) {
  const nameEl = block.querySelector('div[dir="auto"]');
  const username = Array.from(block.querySelectorAll('span[dir="ltr"]'))
    .map((el) => el.textContent.trim())
    .find((t) => t.startsWith('@'));
  return {
    displayName: nameEl ? walkTweetText(nameEl).trim() : '',
    username: username ?? '',
  };
}

function extractCardUrls(article) {
  const cards = outerOnly(article, '[data-testid="card.wrapper"]');
  if (cards.length) {
    return cards
      .map((card) => card.querySelector('a[href]')?.getAttribute('href'))
      .filter(Boolean);
  }
  // 新画面のカードは、画像やブロック要素を含む t.co リンク（本文中のリンクはテキストのみ）
  const links = outerOnly(
    article,
    'a[href^="https://t.co/"]:has(img, div)',
  ).filter((a) => !a.closest(POST_TEXT_SELECTOR));
  return [...new Set(links.map((a) => a.getAttribute('href')))];
}

// innerText だと <a> 内の aria-hidden スパンで URL が複数行に分割されるため DOM を手動ウォークする。
// t.co リンクのみ href を使用し、ハッシュタグ・メンションは子ノードのテキストをそのまま返す。
function walkTweetText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeName === 'IMG') return node.getAttribute('alt') || '';
  if (node.nodeName === 'BUTTON') return ''; // 新画面の「さらに表示」
  if (node.nodeName === 'A') {
    const href = node.getAttribute('href') || '';
    return href.startsWith('https://t.co/')
      ? href
      : Array.from(node.childNodes).map(walkTweetText).join('');
  }
  if (node.nodeName === 'BR') return '\n';
  return Array.from(node.childNodes).map(walkTweetText).join('');
}

function extractBody(article) {
  const els = outerOnly(article, POST_TEXT_SELECTOR);
  if (!els.length) return '';
  return walkTweetText(els[0]);
}

/** 省略された本文を展開する「さらに表示」を返す。省略されていなければ null。 */
function findExpandControl(article) {
  return (
    outerOnly(article, '[data-testid="tweet-text-show-more-link"]')[0] ??
    outerOnly(article, POST_TEXT_SELECTOR)[0]?.querySelector('button') ??
    null
  );
}

/** 本文が省略されていれば展開する。全文を表示できた場合に true を返す。 */
async function expandPostText(article) {
  const control = findExpandControl(article);
  if (!control) return true;
  if (control.nodeName !== 'BUTTON') return false; // リンクの場合は画面遷移してしまう
  control.click();
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    if (!findExpandControl(article)) return true;
  }
  return false;
}

/** pbs.twimg.com の画像 URL の name= パラメータを orig（最高画質）に置き換える。 */
function toOrigImageUrl(src) {
  const url = src.replace(/([?&])name=[^&]*/g, '$1name=orig');
  if (url.includes('name=orig')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}name=orig`;
}

function extractImages(article) {
  const imgs = outerOnly(
    article,
    '[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media/"]',
  );
  const urls = imgs
    .map((img) => img.src || img.getAttribute('src') || '')
    .filter((src) => src.includes('pbs.twimg.com'))
    .map(toOrigImageUrl);
  return [...new Set(urls)];
}

function extractQuotedPost(article) {
  // X の実際のDOM: 引用カードは <div role="link"> の中（<a> ではなく div）
  // 旧構造として [data-testid="quoteTweet"] や nested article もフォールバックで試みる
  const container =
    article.querySelector(QUOTE_FRAME_SELECTOR) ||
    Array.from(article.querySelectorAll('div[role="link"]')).find((el) =>
      el.querySelector('[data-testid="tweetText"]'),
    ) ||
    article.querySelector('[data-testid="quoteTweet"]') ||
    article.querySelector(POST_SELECTOR);

  if (!container || container === article) return null;

  const textEl = container.querySelector(POST_TEXT_SELECTOR);
  if (!textEl) return null;

  const body = walkTweetText(textEl);

  const authorBlock = container.querySelector('[data-testid="User-Name"]');
  const { displayName, username } = authorBlock
    ? parseAuthorBlock(authorBlock)
    : parseNewAuthorBlock(container);
  const authorStr =
    displayName || username ? `${displayName} (${username}): ` : '';

  return `${authorStr}${body}` || null;
}

// --- 記事 (長文) ---

const ARTICLE_TEXT_BLOCKS = [
  ['h1, .longform-header-one, .longform-header-one-narrow', 'heading_1'],
  ['h2, .longform-header-two, .longform-header-two-narrow', 'heading_2'],
  ['h3, h4, h5, h6, .longform-header-three', 'heading_3'],
  ['blockquote, .longform-blockquote', 'quote'],
  ['ol > li, .longform-ordered-list-item', 'numbered_list_item'],
  ['li, .longform-unordered-list-item', 'bulleted_list_item'],
  ['p, .longform-unstyled', 'paragraph'],
];
const ARTICLE_EMBED_SELECTOR =
  'article, [data-testid="tweet"], [data-testid="simpleTweet"], [data-slot="embedded-tweet-frame"]';
const ARTICLE_CODE_SELECTOR = 'pre, [data-testid="markdown-code-block"]';
const ARTICLE_IMAGE_SELECTOR = 'img[src*="pbs.twimg.com/media/"]';
const ARTICLE_MEDIA_SELECTOR = `${ARTICLE_IMAGE_SELECTOR}, video, ${ARTICLE_EMBED_SELECTOR}, ${ARTICLE_CODE_SELECTOR}`;
const ARTICLE_BLOCK_SELECTOR = `div, section, figure, ul, ol, hr, [role="separator"], ${ARTICLE_MEDIA_SELECTOR}, ${ARTICLE_TEXT_BLOCKS.map(([s]) => s).join(', ')}`;
const ARTICLE_IGNORED_SELECTOR = 'style, script, button, svg';

/** Notion の code ブロックが受け付ける言語名のうち主要なもの。これ以外は plain text にする。 */
const NOTION_CODE_LANGUAGES = new Set(
  'bash,c,c#,c++,css,dart,diff,docker,elixir,go,graphql,haskell,html,java,javascript,json,kotlin,lua,makefile,markdown,mermaid,php,powershell,python,r,ruby,rust,scala,shell,sql,swift,toml,typescript,xml,yaml'.split(
    ',',
  ),
);
const CODE_LANGUAGE_ALIASES = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  sh: 'shell',
  zsh: 'shell',
  yml: 'yaml',
  md: 'markdown',
  cpp: 'c++',
  csharp: 'c#',
  dockerfile: 'docker',
};

function findArticleBody(article) {
  return outerOnly(article, ARTICLE_BODY_SELECTOR)[0] ?? null;
}

/** タイムライン上の記事カード（タイトルと抜粋のみで本文がない）かどうか。引用ポスト内のカードは対象外。 */
function isArticleCard(article) {
  if (findArticleBody(article)) return false;

  // 新画面: ポスト本文がなく、通常の写真の枠 (xds-context-menu-trigger) に入っていない画像がある
  if (
    !article.matches('[data-testid]') &&
    !outerOnly(article, POST_TEXT_SELECTOR).length &&
    outerOnly(article, ARTICLE_IMAGE_SELECTOR).some(
      (img) => !img.closest('[data-slot="xds-context-menu-trigger"]'),
    )
  )
    return true;

  // 旧画面
  return Array.from(
    article.querySelectorAll('[data-testid="article-cover-image"]'),
  ).some((el) => {
    const link = el.closest('div[role="link"]');
    return !(
      link &&
      article.contains(link) &&
      link.querySelector('[data-testid="User-Name"]')
    );
  });
}

/** 要素内のテキストを装飾・リンク付きの断片 { text, marks, href } の配列にする。 */
function extractRichSegments(root) {
  const segments = [];
  const push = (text, marks, href) => {
    if (!text) return;
    const last = segments[segments.length - 1];
    if (
      last &&
      last.href === href &&
      JSON.stringify(last.marks) === JSON.stringify(marks)
    ) {
      last.text += text;
    } else {
      segments.push({ text, marks, href });
    }
  };

  const walk = (node, marks, href) => {
    if (node.nodeType === Node.TEXT_NODE) {
      push(node.textContent, marks, href);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.nodeName === 'BR') {
      push('\n', marks, href);
      return;
    }
    if (node !== root) {
      // 画像・埋め込み・入れ子リストは別ブロックとして扱う
      if (node.matches(`${ARTICLE_MEDIA_SELECTOR}, ul, ol`)) return;
      if (node.matches(ARTICLE_IGNORED_SELECTOR)) return;
      if (node.matches('p') && segments.length) push('\n', {}, null);
    }
    if (node.nodeName === 'IMG') {
      push(node.getAttribute('alt') || '', marks, href);
      return;
    }

    const next = { ...marks };
    const style = node.style;
    if (
      node.matches('b, strong') ||
      style?.fontWeight === 'bold' ||
      Number(style?.fontWeight) >= 600
    )
      next.bold = true;
    if (node.matches('i, em') || style?.fontStyle === 'italic')
      next.italic = true;
    if (
      node.matches('s, del, strike') ||
      style?.textDecoration.includes('line-through')
    )
      next.strikethrough = true;
    if (node.matches('code')) next.code = true;

    const nextHref =
      node.nodeName === 'A' && /^https?:/.test(node.href) ? node.href : href;
    for (const child of node.childNodes) walk(child, next, nextHref);
  };

  walk(root, {}, null);
  return segments;
}

function extractArticleCode(el) {
  const codeEl = el.querySelector('code') ?? el.querySelector('pre') ?? el;
  const raw =
    codeEl.className.match?.(/language-([\w+#-]+)/)?.[1]?.toLowerCase() ?? '';
  const language = CODE_LANGUAGE_ALIASES[raw] ?? raw;
  return {
    type: 'code',
    text: codeEl.textContent.replace(/\n$/, ''),
    language: NOTION_CODE_LANGUAGES.has(language) ? language : 'plain text',
  };
}

function extractArticleEmbed(el) {
  const link =
    el.querySelector('time')?.closest('a[href*="/status/"]') ??
    el.querySelector('a[href*="/status/"]');
  if (link) {
    const path = new URL(link.href).pathname.match(
      /^\/[^/]+\/status\/\d+/,
    )?.[0];
    if (path) return { type: 'bookmark', url: `https://x.com${path}` };
  }
  const textEl = el.querySelector(POST_TEXT_SELECTOR) ?? el;
  return {
    type: 'text',
    block: 'quote',
    segments: [{ text: walkTweetText(textEl), marks: {}, href: null }],
  };
}

/**
 * 記事本文の DOM を、出現順の中間表現の配列に変換する。
 * X の記事は Draft.js の longform-* クラスで描画される。素の HTML タグもあわせて判定する。
 */
function extractArticleItems(bodyEl) {
  const items = [];

  const walkChildren = (el) => {
    for (const child of el.childNodes) walk(child);
  };

  const pushText = (el, block) => {
    const segments = extractRichSegments(el);
    if (segments.some((s) => s.text.trim()))
      items.push({ type: 'text', block, segments });
  };

  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.trim();
      if (text)
        items.push({
          type: 'text',
          block: 'paragraph',
          segments: [{ text, marks: {}, href: null }],
        });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches(ARTICLE_IGNORED_SELECTOR)) return;

    if (node.matches(ARTICLE_EMBED_SELECTOR)) {
      items.push(extractArticleEmbed(node));
      return;
    }
    if (node.matches(ARTICLE_CODE_SELECTOR)) {
      items.push(extractArticleCode(node));
      return;
    }
    if (node.matches(ARTICLE_IMAGE_SELECTOR)) {
      items.push({ type: 'image', url: toOrigImageUrl(node.src) });
      return;
    }
    if (node.matches('video')) {
      items.push({ type: 'video' });
      return;
    }
    if (node.matches('hr, [role="separator"]')) {
      items.push({ type: 'divider' });
      return;
    }

    const textBlock = ARTICLE_TEXT_BLOCKS.find(([s]) => node.matches(s));
    if (textBlock) {
      pushText(node, textBlock[1]);
      // テキストブロックの中にある画像・埋め込み・入れ子リストを後続ブロックとして拾う
      const nested = `${ARTICLE_MEDIA_SELECTOR}, ul, ol`;
      for (const el of node.querySelectorAll(nested)) {
        const parent = el.parentElement.closest(nested);
        if (!parent || !node.contains(parent) || parent === node) walk(el);
      }
      return;
    }

    if (node.querySelector(ARTICLE_BLOCK_SELECTOR)) walkChildren(node);
    else pushText(node, 'paragraph');
  };

  walkChildren(bodyEl);
  return items;
}

/** 記事であれば { title, items } を、通常のポストであれば null を返す。 */
function extractArticle(article) {
  const bodyEl = findArticleBody(article);
  if (!bodyEl) return null;
  const titleEl = outerOnly(article, ARTICLE_TITLE_SELECTOR)[0];
  return {
    title: titleEl ? walkTweetText(titleEl).trim() : '',
    items: extractArticleItems(bodyEl),
  };
}

function articleItemsToText(items) {
  return items
    .map((item) => {
      if (item.type === 'text')
        return item.segments.map((s) => s.text).join('');
      return item.type === 'code' ? item.text : '';
    })
    .filter(Boolean)
    .join('\n');
}

/** ポスト全体をスクレイプして TweetData を返す。URL 取得失敗時は null。 */
function scrapeArticle(article) {
  const url = extractTweetUrl(article);
  if (!url) return null;

  const author = extractAuthor(article);
  const common = {
    url,
    datetime: extractDatetime(article),
    author: author ? `${author.displayName} (${author.username})` : '',
  };

  const longform = extractArticle(article);
  if (longform) {
    if (!longform.items.length) return null; // 本文がまだ描画されていない
    // カバー画像を先頭に置き、本文中の画像は出現位置を保つ
    const items = [
      ...extractImages(article).map((src) => ({ type: 'image', url: src })),
      ...longform.items,
    ];
    return {
      ...common,
      title: longform.title,
      articleItems: items,
      body: articleItemsToText(items),
      cardUrls: [],
      imageUrls: items.filter((i) => i.type === 'image').map((i) => i.url),
      quotedPost: null,
    };
  }

  return {
    ...common,
    body: extractBody(article),
    cardUrls: extractCardUrls(article),
    imageUrls: extractImages(article),
    quotedPost: extractQuotedPost(article),
  };
}

/**
 * 保存できる中身がないかどうか。カバー画像のない記事カードや、描画途中のポストが該当する。
 * 動画だけ・引用だけのポストは URL を残す意味があるため対象外。
 */
function isEmptyPost(article, postData) {
  return !(
    postData.articleItems ||
    postData.body.trim() ||
    postData.imageUrls.length ||
    postData.cardUrls.length ||
    postData.quotedPost ||
    article.querySelector(
      `video, [data-testid="videoPlayer"], img[src*="_thumb/"], ${QUOTE_FRAME_SELECTOR}, div[role="link"]:has([data-testid="User-Name"])`,
    )
  );
}

// ============================================================
// SECTION 5: DATA PIPELINE
// ============================================================

function mimeFromUrl(url) {
  if (url.includes('format=png') || url.includes('.png')) return 'image/png';
  if (url.includes('format=webp') || url.includes('.webp')) return 'image/webp';
  if (url.includes('format=gif') || url.includes('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function extFromMime(mime) {
  return (
    {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
    }[mime] || 'jpg'
  );
}

/**
 * 画像 URL リストを Notion にアップロードしてファイルオブジェクト配列を返す。
 * POST /v1/file_uploads (multipart) を試み、失敗時は外部 URL 参照にフォールバック。
 * 外部 URL にフォールバックした画像がある場合は hasFallback: true を返す。
 */
async function uploadImages(imageUrls) {
  const fileObjects = [];
  let hasFallback = false;
  for (let i = 0; i < imageUrls.length; i++) {
    const url = imageUrls[i];
    const mime = mimeFromUrl(url);
    const filename = `post-img-${i}.${extFromMime(mime)}`;
    let fileObj;

    try {
      const buffer = await gmFetchBinary(url);
      log.debug('Uploading', filename, buffer.byteLength, 'bytes');
      // Step 1: pending な file upload を作成 → { id, upload_url, ... }
      const record = await notionCreateFileUpload(filename, buffer, mime);
      log.debug('file_uploads response:', JSON.stringify(record));
      // Step 2: upload_url に PUT してステータスを "uploaded" に変更
      const uploadUrl = record.upload_url ?? record.url ?? record.signed_url;
      if (!uploadUrl)
        throw new Error(`No upload URL in response: ${JSON.stringify(record)}`);
      await notionCompleteFileUpload(uploadUrl, filename, buffer, mime);
      fileObj = { type: 'file_upload', file_upload: { id: record.id } };
      log.debug('Upload complete:', record.id);
    } catch (err) {
      log.warn('Upload failed, falling back to external URL:', url, err);
      fileObj = { type: 'external', name: filename, external: { url } };
      hasFallback = true;
    }

    fileObjects.push(fileObj);
    if (i < imageUrls.length - 1) await sleep(400);
  }
  return { fileObjects, hasFallback };
}

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/**
 * 本文末尾の URL を抜き出して (cleanedBody, linkUrls) を返す。
 * URL が見つからない場合は linkUrl: null を返す。
 */
function extractLinksFromBody(body) {
  const urlRe = /https?:\/\/\S+/g;
  const matches = Array.from(body.matchAll(urlRe));

  if (matches.length === 0) return { body, linkUrls: [] };

  const linkUrls = matches.map((m) => m[0]);
  const cleaned = body.replace(urlRe, '').replace(/\s+/g, ' ').trim();

  return { body: cleaned, linkUrls };
}

function extractPostId(url) {
  return url?.match(/\/status\/(\d+)/)?.[1] ?? url;
}

/**
 * uploadImages() が返すファイルオブジェクト配列を Notion image ブロック配列に変換する。
 * 1 枚: 単一 image ブロック
 * 2 枚以上: column_list > column[] > image ブロック (横並びレイアウト)
 */
function buildImageBlocks(fileObjects) {
  const blocks = fileObjects.map((fo) => {
    if (fo.type === 'file_upload') {
      return {
        object: 'block',
        type: 'image',
        image: { type: 'file_upload', file_upload: { id: fo.file_upload.id } },
      };
    }
    return {
      object: 'block',
      type: 'image',
      image: { type: 'external', external: { url: fo.external.url } },
    };
  });

  if (blocks.length <= 1) return blocks;

  return [
    {
      object: 'block',
      type: 'column_list',
      column_list: {
        children: blocks.map((b) => ({
          object: 'block',
          type: 'column',
          column: { children: [b] },
        })),
      },
    },
  ];
}

/**
 * ページコンテンツとして追加するブロック配列を組み立てる。
 */
function buildPageBlocks(postData, imageBlocks, linkUrls) {
  const blocks = [];

  blocks.push({
    object: 'block',
    type: 'paragraph',
    paragraph: {
      rich_text: [
        {
          type: 'text',
          text: { content: truncate(postData.body, 2000), link: null },
        },
      ],
      color: 'default',
    },
  });

  if (postData.quotedPost) {
    blocks.push({
      object: 'block',
      type: 'quote',
      quote: {
        rich_text: [
          {
            type: 'text',
            text: { content: truncate(postData.quotedPost, 2000) },
          },
        ],
        color: 'default',
      },
    });
  }

  blocks.push(...imageBlocks);

  for (const url of linkUrls) {
    blocks.push({
      object: 'block',
      type: 'bookmark',
      bookmark: { caption: [], url },
    });
  }

  const lastType = blocks[blocks.length - 1]?.type;
  if (lastType && !['bookmark', 'image', 'column_list'].includes(lastType)) {
    blocks.push({
      object: 'block',
      type: 'paragraph',
      paragraph: { rich_text: [], color: 'default' },
    });
  }

  return blocks;
}

const NOTION_MAX_CHILDREN = 100;
const NOTION_MAX_RICH_TEXT = 100;

function chunkArray(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size)
    chunks.push(array.slice(i, i + size));
  return chunks;
}

/** Notion の rich_text 上限 (1 要素 2000 文字) に収まるよう分割する。サロゲートペアは分断しない。 */
function toRichText({ text, marks = {}, href = null }) {
  return (text.match(/.{1,1000}/gsu) ?? []).map((content) => ({
    type: 'text',
    text: { content, link: href ? { url: href } : null },
    annotations: marks,
  }));
}

/** 記事の中間表現を Notion ブロック配列に変換する。fileObjects は image の出現順に対応する。 */
async function buildArticleBlocks(items, fileObjects, postUrl) {
  const tcoUrls = [
    ...new Set(
      items
        .flatMap((item) => item.segments ?? [])
        .map((s) => s.href)
        .filter((href) => href?.startsWith('https://t.co/')),
    ),
  ];
  const resolved = new Map(
    await Promise.all(tcoUrls.map(async (u) => [u, await resolveTcoUrl(u)])),
  );

  const makeBlocks = (type, richText, extra = {}) =>
    chunkArray(richText, NOTION_MAX_RICH_TEXT).map((rich_text) => ({
      object: 'block',
      type,
      [type]: { rich_text, ...extra },
    }));

  let imageIndex = 0;
  return items.flatMap((item) => {
    switch (item.type) {
      case 'text':
        return makeBlocks(
          item.block,
          item.segments.flatMap((s) =>
            toRichText({ ...s, href: resolved.get(s.href) ?? s.href }),
          ),
        );
      case 'code':
        return makeBlocks('code', toRichText(item), {
          language: item.language,
        });
      case 'image':
        return buildImageBlocks([fileObjects[imageIndex++]]);
      case 'bookmark':
        return [
          {
            object: 'block',
            type: 'bookmark',
            bookmark: { caption: [], url: item.url },
          },
        ];
      case 'video':
        return makeBlocks(
          'paragraph',
          toRichText({ text: '（動画: 元の記事を参照）', href: postUrl }),
        );
      case 'divider':
        return [{ object: 'block', type: 'divider', divider: {} }];
      default:
        return [];
    }
  });
}

function buildNotionProperties(postData) {
  const postId = extractPostId(postData.url);
  const props = {
    Title: {
      title: [
        {
          text: {
            content: postData.title
              ? truncate(postData.title, 2000)
              : truncate(postData.body, 50),
          },
        },
      ],
    },
    URL: {
      url: postData.url,
    },
    ID: {
      rich_text: [{ text: { content: postId } }],
    },
    Author: {
      rich_text: [{ text: { content: postData.author } }],
    },
    Body: {
      rich_text: [{ text: { content: truncate(postData.body, 2000) } }],
    },
    QuotedPost: {
      rich_text: [{ text: { content: postData.quotedPost || '' } }],
    },
  };

  if (postData.datetime) {
    props.PostedAt = { date: { start: postData.datetime } };
  }

  return props;
}

// ============================================================
// SECTION 6: BUTTON INJECTION
// ============================================================

let authAlerted = false;

function setButtonState(button, btnState) {
  button.dataset.notionSave = btnState;

  const label = button.querySelector('.nx-label');
  if (!label) return;

  switch (btnState) {
    case 'pending':
      label.textContent = '保存';
      button.disabled = false;
      button.style.opacity = '1';
      button.style.cursor = 'pointer';
      break;
    case 'saving':
      label.textContent = '…';
      button.disabled = true;
      button.style.opacity = '0.5';
      button.style.cursor = 'default';
      break;
    case 'saved':
      label.textContent = '✅';
      button.disabled = false;
      button.style.opacity = '1';
      button.style.cursor = 'pointer';
      button.title = 'クリックで Notion のページを開く';
      break;
    case 'saved_partial':
      label.textContent = '✅⚠';
      button.disabled = false;
      button.style.opacity = '1';
      button.style.cursor = 'pointer';
      button.title =
        '保存済み（一部画像は外部URL参照のため将来リンク切れの可能性あり）。クリックで Notion のページを開く';
      break;
    case 'error':
      label.textContent = '！';
      button.disabled = false;
      button.style.color = '#f4212e';
      button.style.cursor = 'pointer';
      setTimeout(() => {
        if (button.dataset.notionSave === 'error')
          setButtonState(button, 'pending');
      }, 3000);
      break;
  }
}

function createSaveButton(article, isSaved) {
  const btn = document.createElement('button');
  btn.style.cssText = [
    'background:none',
    'border:none',
    'padding:0 8px',
    'cursor:pointer',
    'font-size:13px',
    'color:rgb(83, 100, 113)',
    'display:flex',
    'align-items:center',
    'line-height:1',
    'vertical-align:middle',
  ].join(';');

  const label = document.createElement('span');
  label.className = 'nx-label';
  btn.appendChild(label);

  if (isSaved) {
    setButtonState(btn, 'saved');
  } else {
    btn.dataset.notionSave = 'pending';
    label.textContent = '保存';
  }

  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (btn.dataset.notionSave.startsWith('saved')) openSavedPage(article);
    else await handleSaveClick(article, btn);
  });

  return btn;
}

/** 保存先の Notion ページを新しいタブで開く。 */
function openSavedPage(article) {
  const url = extractTweetUrl(article);
  const pageUrl = url && state.savedPages.get(extractPostId(url));
  if (pageUrl) window.open(pageUrl, '_blank', 'noopener');
  else showToast('保存先の Notion ページが見つかりません。', 'error');
}

async function handleSaveClick(article, button) {
  if (isArticleCard(article)) {
    showToast(
      '記事は本文を表示した画面（詳細画面）で保存してください。',
      'warn',
    );
    return;
  }

  setButtonState(button, 'saving');
  if (!(await expandPostText(article))) {
    showToast(
      '本文が省略されています。「さらに表示」で全文を表示してから保存してください。',
      'warn',
    );
    setButtonState(button, 'pending');
    return;
  }

  const postData = scrapeArticle(article);
  if (!postData) {
    setButtonState(button, 'error');
    return;
  }
  if (isEmptyPost(article, postData)) {
    showToast(
      '保存できる内容が見つかりません。記事の場合は詳細画面で保存してください。',
      'warn',
    );
    setButtonState(button, 'pending');
    return;
  }

  try {
    const { fileObjects, hasFallback } = await uploadImages(postData.imageUrls);
    postData.body = await resolveTcoUrlsInText(postData.body);

    let blocks;
    if (postData.articleItems) {
      blocks = await buildArticleBlocks(
        postData.articleItems,
        fileObjects,
        postData.url,
      );
    } else {
      // カード URL は本文に追記せず bookmark ブロックとして使用する
      // card.wrapper がない場合は本文末尾の URL を抽出して bookmark に使い、ブロック本文からは削除する
      // プロパティの Body には URL を残すため postData.body は変更しない
      let linkUrls = [];
      let blockBody = postData.body;
      if (postData.cardUrls.length > 0) {
        linkUrls = await Promise.all(postData.cardUrls.map(resolveTcoUrl));
      } else {
        const extracted = extractLinksFromBody(postData.body);
        blockBody = extracted.body;
        linkUrls = extracted.linkUrls;
      }

      blocks = buildPageBlocks(
        { ...postData, body: blockBody },
        buildImageBlocks(fileObjects),
        linkUrls,
      );
    }

    const properties = buildNotionProperties(postData);
    const page = await notionCreatePageWithBlocks(properties, blocks);
    state.savedPages.set(extractPostId(postData.url), page.url);
    setButtonState(button, hasFallback ? 'saved_partial' : 'saved');
    log.debug('Saved:', postData.url);
    if (hasFallback) {
      showToast(
        '一部の画像のアップロードに失敗しました。外部URL参照で保存されましたが、将来リンク切れの可能性があります。',
        'warn',
      );
    }
  } catch (err) {
    log.error('Save failed:', err);
    if (err.status === 401 && !authAlerted) {
      authAlerted = true;
      showToast('Notion トークンが無効です。設定を確認してください。', 'error');
    }
    setButtonState(button, 'error');
  }
}

/**
 * article にボタンを注入する。
 * 同じポストのボタンが既にある場合はスキップ。
 * （X の React が内部再レンダリングでボタンを消した場合や、要素を別のポストに使い回した場合は注入し直す）
 */
function injectButton(article) {
  if (article.parentElement?.closest(POST_SELECTOR)) return; // 引用・埋め込みポスト

  const url = extractTweetUrl(article);
  if (!url) return; // 広告・プロモーションポスト等

  const postId = extractPostId(url);
  const existing = article.querySelector('[data-notion-save]');
  if (existing?.dataset.notionPostId === postId) return;

  // outerOnly で引用ポスト内の [role="group"] を除外して外側のアクションバーを取得
  // 新画面ではアクションバー以外の group もあるため、返信・いいね等を含むものを優先する
  const actionBars = outerOnly(article, '[role="group"]');
  const actionBar =
    actionBars.find((el) => el.querySelector('[data-engagement-action]')) ??
    (article.matches('[data-testid="tweet"]') ? actionBars[0] : null);
  if (!actionBar) return;

  existing?.remove();
  const btn = createSaveButton(article, state.savedPages.has(postId));
  btn.dataset.notionPostId = postId;
  actionBar.appendChild(btn);
}

/** state.ready 完了後、既に注入済みで pending のボタンを ✅ に更新。 */
function updateExistingButtons() {
  document.querySelectorAll('[data-notion-save="pending"]').forEach((btn) => {
    const article = btn.closest(POST_SELECTOR);
    if (!article) return;
    const url = extractTweetUrl(article);
    if (url && state.savedPages.has(extractPostId(url))) {
      setButtonState(btn, 'saved');
    }
  });
}

// ============================================================
// SECTION 7: MUTATION OBSERVER
// ============================================================

let _observer = null;

function startObserver() {
  // 設定変更後の再 init 時に二重起動しないよう既存オブザーバーを切断する
  if (_observer) _observer.disconnect();
  _observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        node.querySelectorAll(POST_SELECTOR).forEach(injectButton);
        // article の中身が後から描画される場合もあるため、親の article も対象にする
        const article = node.closest(POST_SELECTOR);
        if (article) injectButton(article);
      }
    }
  });
  _observer.observe(document.body, { childList: true, subtree: true });
  return _observer;
}

// ============================================================
// SECTION 8: INIT
// ============================================================

async function loadSavedPages() {
  try {
    const pages = await notionQueryAllSavedPages();
    for (const [id, url] of pages) state.savedPages.set(id, url);
    log.debug('Loaded', state.savedPages.size, 'saved posts');
  } catch (err) {
    log.warn(
      `Failed to load saved posts (status: ${err?.status ?? '?'}, body: ${err?.body ?? err?.message ?? err}):`,
      err,
    );
  }
}

async function init() {
  if (!isConfigured()) {
    showSettingsModal();
    return;
  }

  log.debug('Initializing...');

  // 既存ポストに先にボタンを注入しておき、ready 後に ✅ を更新する
  startObserver();
  document.querySelectorAll(POST_SELECTOR).forEach(injectButton);

  await loadSavedPages();
  state.ready = true;
  updateExistingButtons();

  log.debug('Ready. Saved posts:', state.savedPages.size);
}

init();
