'use strict';

function errOf(status, body) {
  const t = String(body || '').slice(0, 400);
  let hint = '请求失败';
  if (status === 401 || status === 403) hint = 'API Key 无效或没有权限';
  else if (status === 402) hint = '账户余额不足';
  else if (status === 404) hint = 'Base URL 或模型名不对';
  else if (status === 429) hint = '请求太频繁或额度用尽';
  else if (status >= 500) hint = '服务端出错，稍后再试';
  const e = new Error(hint + '（HTTP ' + status + '）');
  e.code = 'HTTP_' + status;
  e.detail = t;
  return e;
}

function normBase(b) {
  let s = String(b || '').trim().replace(/\/+$/, '');
  if (!s) {
    const e = new Error('没有填 Base URL');
    e.code = 'NO_BASE';
    throw e;
  }
  if (!/^https?:\/\//i.test(s)) {
    const host = s.split('/')[0];
    const isLocal =
      /^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(host) ||
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
      /\.local(:|$)/i.test(host);
    s = (isLocal ? 'http://' : 'https://') + s;
  }
  return s;
}

function buildRequest(opts, stream) {
  const { baseUrl, apiKey, model, messages, temperature, maxTokens, extraHeaders, extraBody } = opts;
  if (!model) {
    const e = new Error('没有填模型名');
    e.code = 'NO_MODEL';
    throw e;
  }
  const url = normBase(baseUrl) + '/chat/completions';
  const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) };
  if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
  const body = {
    model,
    messages,
    stream: !!stream,
    temperature: typeof temperature === 'number' ? temperature : 0.8,
    max_tokens: typeof maxTokens === 'number' ? maxTokens : 512,
    ...(extraBody || {}),
  };
  return { url, headers, body };
}

async function doFetch(url, headers, body, signal) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    const code = (e.cause && e.cause.code) || '';
    const err = new Error('连不上服务器' + (code ? '（' + code + '）' : '') + '，检查 Base URL 和网络');
    err.code = 'NET';
    err.detail = e.message;
    throw err;
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw errOf(res.status, t);
  }
  return res;
}

async function chatOnce(opts) {
  const { url, headers, body } = buildRequest(opts, false);
  const res = await doFetch(url, headers, body, opts.signal);
  const j = await res.json();
  return {
    text: (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '',
    finish: (j.choices && j.choices[0] && j.choices[0].finish_reason) || null,
    usage: j.usage || null,
  };
}

async function chatStream(opts) {
  const { url, headers, body } = buildRequest(opts, true);
  const res = await doFetch(url, headers, body, opts.signal);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  let finish = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line || line.startsWith(':')) continue;
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') { buf = ''; break; }
      try {
        const j = JSON.parse(payload);
        const ch = j.choices && j.choices[0];
        if (!ch) continue;
        const d = (ch.delta && ch.delta.content) || '';
        if (d) {
          full += d;
          if (opts.onDelta) opts.onDelta(d, full);
        }
        if (ch.finish_reason) finish = ch.finish_reason;
      } catch (_) {}
    }
  }
  return { text: full, finish };
}

async function testConnection(opts) {
  const r = await chatOnce({
    ...opts,
    messages: [{ role: 'user', content: 'ping' }],
    maxTokens: 8,
    temperature: 0,
  });
  return r;
}

module.exports = { chatOnce, chatStream, testConnection, errOf, normBase };