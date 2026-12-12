import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { store, issuer, resource, scope, metadata } from '../lib/oauth.mjs';
const verifier = randomBytes(32).toString('base64url');
const params = {
  client_id: 'mast3kmedia-dot',
  redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect',
  resource,
  scope,
  response_type: 'code',
  state: 'test-state',
  code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
};
test('OAuth restricts callbacks, audience, scopes and PKCE. Codes and refresh tokens are single use.', () => {
  const db = store(new Database(':memory:'), 'admin');
  for (const change of [
    { redirect_uri: 'https://example.com' },
    { resource: issuer },
    { scope: 'root' },
    { client_id: 'other' },
    { code_challenge_method: 'plain' },
  ])
    assert.throws(() => db.request({ ...params, ...change }));
  const issue = () =>
    new URL(db.authorize(db.request(params), true)).searchParams;
  const response = issue();
  assert.equal(response.get('iss'), metadata.issuer);
  assert.equal(response.get('state'), params.state);
  const args = {
    ...params,
    code: response.get('code'),
    grant_type: 'authorization_code',
    code_verifier: verifier,
  };
  assert.throws(() =>
    db.exchange({
      ...args,
      code: issue().get('code'),
      code_verifier: 'a'.repeat(43),
    }),
  );
  const grant = db.exchange(args);
  assert.throws(() => db.exchange(args));
  assert(db.get('access', grant.access_token));
  assert(!db.get('access', grant.refresh_token));
  const refresh = {
    client_id: params.client_id,
    grant_type: 'refresh_token',
    refresh_token: grant.refresh_token,
  };
  const next = db.exchange(refresh);
  assert.throws(() => db.exchange(refresh));
  db.revoke(next.access_token);
  assert(!db.get('access', grant.access_token));
  assert(!db.get('refresh', next.refresh_token));
  const denied = new URL(db.authorize(db.request(params), false));
  assert.equal(denied.searchParams.get('error'), 'access_denied');
  assert(!denied.searchParams.has('code'));
});
test('registration restricts callbacks and binds the code to a single public client', () => {
  const db = store(new Database(':memory:'), 'admin');
  assert.throws(() => db.register({ redirect_uris: ['https://example.com/'] }));
  const first = db.register({ redirect_uris: [params.redirect_uri] });
  const second = db.register({ redirect_uris: [params.redirect_uri] });
  const code = () =>
    new URL(
      db.authorize(db.request({ ...params, client_id: first.client_id }), true),
    ).searchParams.get('code');
  const args = {
    ...params,
    code_verifier: verifier,
    grant_type: 'authorization_code',
  };
  assert.throws(() =>
    db.exchange({ ...args, client_id: second.client_id, code: code() }),
  );
  const grant = db.exchange({
    ...args,
    client_id: first.client_id,
    code: code(),
  });
  assert(db.get('access', grant.access_token));
  db.clear();
  assert(!db.get('access', grant.access_token));
});
import Database from 'better-sqlite3';
import express from 'express';
import jwt from 'jsonwebtoken';
import { mountMcpHttp } from '../lib/mcp-http.mjs';
import { mcpTool, mcpToolList } from './fixtures.mjs';

test('admin consent, tool boundaries, revisions, disconnect', async (t) => {
  const app = express(),
    db = new Database(':memory:');
  app.use(express.json());
  const jwtSecret = randomBytes(32).toString('hex');
  mountMcpHttp(app, {
    db,
    jwtSecret,
    mcpAuthToken: 'legacy',
    adminUser: 'test',
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => {
    server.close();
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const sign = (username) =>
    jwt.sign({ username }, jwtSecret, { expiresIn: 60 });
  const post = (path, body, token, origin = issuer) =>
    fetch(base + '/oauth/' + path, {
      method: 'POST',
      headers: {
        origin,
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const { client_id } = await (
    await post('register', { redirect_uris: [params.redirect_uri] })
  ).json();
  const start = await fetch(
    base + '/oauth/authorize?' + new URLSearchParams({ ...params, client_id }),
    { redirect: 'manual' },
  );
  const request = new URL(start.headers.get('location')).searchParams.get(
    'request',
  );
  const body = { request, allow: true };
  const admin = sign('test');
  for (const token of ['legacy', sign('other')])
    assert.equal((await post('authorize', body, token)).status, 403);
  assert.equal((await post('authorize', body, admin, 'null')).status, 403);
  const { redirect } = await (await post('authorize', body, admin)).json();
  const code = new URL(redirect).searchParams.get('code');
  const { access_token } = await (
    await fetch(base + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({
        client_id,
        code,
        redirect_uri: params.redirect_uri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    })
  ).json();
  assert.ok(access_token);
  const tools = await mcpToolList(base, access_token);
  const old = await mcpToolList(base, 'legacy');
  assert.equal(tools.length, old.length + 11);
  assert.ok(
    !old.some(
      (t) =>
        t.name.includes('lead') ||
        t.name.includes('pricing') ||
        t.name.includes('portfolio_experience'),
    ),
  );
  t.diagnostic('Admin tools: ' + tools.length);
  const call = (name, args) => mcpTool(base, access_token, name, args);
  const row = (
    await call('create_lead', {
      email: 'test@example.com',
      brief: 'Test',
      project_type: 'Site',
    })
  ).data;
  assert.equal((await call('list_leads', { query: 'example' })).data.length, 1);
  const ref = { id: row.id, revision: row.revision };
  assert.equal(
    (await call('update_lead', { ...ref, status: 'contacted' })).data.status,
    'contacted',
  );
  assert.ok((await call('delete_lead', ref)).isError);
  ref.revision = (await call('get_lead', { id: row.id })).data.revision;
  assert.equal((await call('delete_lead', ref)).data.deleted, row.id);
  const patch = { offerTitle: 'Test' };
  const { revision } = (await call('preview_pricing', { patch })).data;
  assert.notEqual((await call('get_pricing')).data.config.offerTitle, 'Test');
  assert.equal(
    (await call('update_pricing', { revision, patch })).data.config.offerTitle,
    'Test',
  );
  assert.ok((await call('update_pricing', { revision, patch })).isError);

  const expPatch = { default_view: 'timeline', spotlight_label: 'Fokus projekt' };
  const expPreview = (await call('preview_portfolio_experience', { patch: expPatch })).data;
  assert.ok(expPreview.changed.includes('default_view'));
  assert.equal((await call('get_portfolio_experience')).data.config.default_view, 'grid');
  const expUpdated = (await call('update_portfolio_experience', { revision: expPreview.revision, patch: expPatch })).data;
  assert.equal(expUpdated.config.default_view, 'timeline');
  assert.ok((await call('update_portfolio_experience', { revision: expPreview.revision, patch: expPatch })).isError);

  assert.equal((await post('disconnect', { allow: true }, admin)).status, 200);
  assert.equal(
    (
      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + access_token },
      })
    ).status,
    401,
  );
});
