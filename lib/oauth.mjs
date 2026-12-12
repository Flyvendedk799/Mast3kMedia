import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
class Invalid extends Error {}
export const issuer = 'https://mast3kmedia.dk';
export const resource = issuer + '/mcp';
export const scope = 'mast3kmedia.admin';
export const challenge =
  'Bearer realm="Mast3kMedia", resource_metadata="' +
  issuer +
  '/.well-known/oauth-protected-resource/mcp", scope="' +
  scope +
  '"';
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
const client = 'mast3kmedia-dot';
export const metadata = {
  issuer,
  registration_endpoint: issuer + '/oauth/register',
  resource_indicators_supported: true,
  authorization_endpoint: issuer + '/oauth/authorize',
  token_endpoint: issuer + '/oauth/token',
  revocation_endpoint: issuer + '/oauth/revoke',
  authorization_response_iss_parameter_supported: true,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: [scope],
};
const hash = (s) => createHash('sha256').update(s).digest('base64url');
const rand = () => randomBytes(32).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
function requireValid(value) {
  if (!value) throw new Invalid('invalid_request');
}

export function store(db, owner) {
  db.exec(
    'create table if not exists mcp_grants (digest text primary key, kind text, expires integer, data text)',
  );
  const drop = db.prepare('delete from mcp_grants where expires<=?');
  function put(kind, ttl, data) {
    const secret = rand();
    drop.run(now());
    // Bound public registration and authorization state without evicting active grants.
    if (kind === 'client' || kind === 'request') {
      const { count } = db
        .prepare('SELECT count(*) AS count FROM mcp_grants WHERE kind=?')
        .get(kind);
      if (count >= 4096) throw new Invalid('temporarily_unavailable');
    }
    db.prepare('insert into mcp_grants values (?,?,?,?)').run(
      hash(secret),
      kind,
      now() + ttl,
      JSON.stringify({ ...data, owner, resource, scope, client }),
    );
    return secret;
  }
  function get(kind, s, consume = false) {
    if (typeof s !== 'string' || s.length !== 43) return;
    const row = db
      .prepare(
        (consume ? 'delete from mcp_grants' : 'select data from mcp_grants') +
          ' where digest=? and kind=? and expires>?' +
          (consume ? ' returning data' : ''),
      )
      .get(hash(s), kind, now());
    if (!row) return;
    const d = JSON.parse(row.data);
    if (
      d.owner === owner &&
      d.client === client &&
      d.resource === resource &&
      d.scope === scope
    )
      return d;
  }
  // Only ChatGPT's published HTTPS callback may be registered. No caller-supplied origins.
  function register(p) {
    requireValid(
      p &&
        Array.isArray(p.redirect_uris) &&
        p.redirect_uris.length === 1 &&
        p.redirect_uris[0] === callback,
    );
    return {
      client_id: put('client', 365 * 86400, {}),
      client_id_issued_at: now(),
      token_endpoint_auth_method: 'none',
      redirect_uris: [callback],
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      scope,
    };
  }
  function request(p) {
    requireValid(
      (p.client_id === client || get('client', p.client_id)) &&
        p.redirect_uri === callback &&
        p.response_type === 'code' &&
        p.code_challenge_method === 'S256' &&
        /^[A-Za-z0-9_-]{43}$/.test(p.code_challenge || '') &&
        p.resource === resource &&
        (!p.scope || p.scope === scope) &&
        p.state &&
        p.state.length <= 4096,
    );
    return put('request', 600, {
      registered: p.client_id,
      state: p.state,
      challenge: p.code_challenge,
    });
  }
  function authorize(id, approve) {
    const d = get('request', id, true);
    requireValid(d);
    const url = new URL(callback);
    url.searchParams.set('iss', issuer);
    url.searchParams.set('state', d.state);
    if (approve)
      url.searchParams.set(
        'code',
        put('code', 90, { registered: d.registered, challenge: d.challenge }),
      );
    else url.searchParams.set('error', 'access_denied');
    return url.href;
  }
  function exchange(p) {
    requireValid(
      (p.client_id === client || get('client', p.client_id)) &&
        (!p.resource || p.resource === resource) &&
        (!p.scope || p.scope === scope),
    );
    let family = rand();
    if (p.grant_type === 'authorization_code') {
      requireValid(
        p.redirect_uri === callback &&
          /^[A-Za-z0-9._~-]{43,128}$/.test(p.code_verifier || ''),
      );
      const d = get('code', p.code, true);
      if (
        !d ||
        d.registered !== p.client_id ||
        d.challenge !== hash(p.code_verifier)
      )
        throw new Invalid('invalid_grant');
    } else if (p.grant_type === 'refresh_token') {
      const d = get('refresh', p.refresh_token, true);
      if (!d || d.registered !== p.client_id)
        throw new Invalid('invalid_grant');
      family = d.family;
    } else throw new Invalid('unsupported_grant_type');
    return {
      access_token: put('access', 1800, { registered: p.client_id, family }),
      refresh_token: put('refresh', 30 * 86400, {
        registered: p.client_id,
        family,
      }),
      expires_in: 1800,
      token_type: 'Bearer',
      scope,
    };
  }
  function revoke(token) {
    const grant = get('refresh', token) || get('access', token);
    if (grant)
      db.prepare(
        "delete from mcp_grants where json_extract(data,'$.family')=?",
      ).run(grant.family);
  }
  return {
    register,
    get,
    request,
    authorize,
    exchange,
    revoke,
    clear: () => db.exec("delete from mcp_grants where kind!='client'"),
  };
}

export function mountOAuth(app, db, owner, isAdmin) {
  const grants = store(db, owner);
  app.get(
    [
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-protected-resource',
    ],
    (_, res) =>
      res.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: [scope],
        bearer_methods_supported: ['header'],
      }),
  );
  app.get('/.well-known/oauth-authorization-server', (_, res) =>
    res.json(metadata),
  );
  const router = express.Router();
  router.use(express.urlencoded({ extended: false, limit: '16kb' }));
  router.use((req, res, next) => {
    res
      .set('Cache-Control', 'no-store')
      .set('Referrer-Policy', 'strict-origin');
    next();
  });
  router.post('/register', (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    res.status(201).json(grants.register(req.body));
  });
  router.post('/token', (req, res) => {
    if (!req.is('application/x-www-form-urlencoded'))
      return res.sendStatus(415);
    res.json(grants.exchange(req.body));
  });
  router.post('/revoke', (req, res) => {
    if (!req.is('application/x-www-form-urlencoded'))
      return res.sendStatus(415);
    grants.revoke(req.body.token);
    res.sendStatus(200);
  });
  router.get(['/authorize', '/disconnect'], (req, res) => {
    const disconnect = req.path === '/disconnect';
    if (!disconnect && !req.query.request) {
      return res.redirect(
        303,
        issuer + '/oauth/authorize?request=' + grants.request(req.query),
      );
    }
    if (!disconnect) requireValid(grants.get('request', req.query.request));
    const nonce = rand();
    res.set(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; connect-src 'self'; form-action 'self'",
    );
    res.send(`<!doctype html><html lang="da"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mast3kMedia · ChatGPT</title>
<style>body{background:#121416;color:#fff;font:17px/1.6 system-ui;margin:0}main{max-width:470px;margin:9vh auto;padding:32px}strong,a{color:#c1fa63}h1{line-height:1.15}button{background:#c1fa63;padding:14px;border:0;border-radius:12px;width:100%;margin-top:12px;font:inherit;font-weight:650;cursor:pointer}button+button{background:#303335;color:white}</style>
<main><strong>Mast3kMedia &nbsp; / &nbsp; ChatGPT</strong>
<h1>${disconnect ? 'Afbryd ChatGPT' : 'Forbind din administratorkonto'}</h1>
<p>${disconnect ? 'Alle aktive forbindelser og ventende godkendelser bliver fjernet.' : 'ChatGPT og Dot kan læse kundehenvendelser, redigere og slette leads, ændre priser og visningsindstillinger samt administrere, sammenligne, klone, udgive og slette projekter, samlinger, snapshots, blogindlæg og medier.'}</p>
<p id="info" role="status">Tjekker login…</p>
<a id="login" href="/admin/" target="_blank" rel="noopener" hidden>Log ind i admin, og vend tilbage hertil</a>
<div id="actions" hidden><button id="approve">${disconnect ? 'Afbryd alle forbindelser' : 'Tillad administratoradgang'}</button><button id="cancel">Annuller</button></div>
</main><script nonce="${nonce}">
const info=document.querySelector('#info'), login=document.querySelector('#login'), actions=document.querySelector('#actions');
const headers=()=>({Authorization:'Bearer '+(localStorage.getItem('m3k_token')||'')});
async function check(){
 const valid=await fetch('/api/auth/me',{headers:headers()}).then(r=>r.ok).catch(()=>false);
 login.hidden=valid;actions.hidden=!valid;info.textContent=valid?'Logget ind som administrator':'Du skal logge ind hos Mast3kMedia først.';
}
window.addEventListener('storage',check);check();
async function decide(allow){
 actions.hidden=true;
 try {
 const r=await fetch(location.pathname,{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({allow,request:new URLSearchParams(location.search).get('request')})});
 if(!r.ok)throw Error();
 location.replace((await r.json()).redirect);
 }catch{info.textContent='Godkendelsen udløb eller blev afvist. Start igen fra ChatGPT.';}
}
document.querySelector('#approve').onclick=()=>decide(true);
document.querySelector('#cancel').onclick=()=>decide(false);
</script></html>`);
  });
  router.post(['/authorize', '/disconnect'], (req, res) => {
    if (
      req.headers.origin !== issuer ||
      !req.is('application/json') ||
      !isAdmin(req)
    )
      return res.sendStatus(403);
    requireValid(typeof req.body.allow === 'boolean');
    if (req.path === '/disconnect') {
      if (req.body.allow) grants.clear();
      return res.json({ redirect: issuer + '/admin/' });
    }
    res.json({ redirect: grants.authorize(req.body.request, req.body.allow) });
  });
  router.use((err, req, res, next) => {
    if (err instanceof Invalid)
      return res.status(400).json({ error: err.message });
    res.sendStatus(500);
  });
  app.use('/oauth', router);
  return grants;
}
