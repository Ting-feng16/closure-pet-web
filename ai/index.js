'use strict';

const persona = require('./persona');
const usage = require('./usage');
const { chatStream, testConnection } = require('./provider');

function profileList(cfg) {
  const ai = (cfg && cfg.ai) || {};
  return Array.isArray(ai.profiles) ? ai.profiles : [];
}

function activeProfile(cfg) {
  const ai = (cfg && cfg.ai) || {};
  const list = profileList(cfg);
  if (!list.length) return null;
  const id = ai.activeProfile;
  return list.find((p) => p.id === id) || list[0];
}

function buildMessages(cfg, memory, userText, vars) {
  const ai = (cfg && cfg.ai) || {};
  const sys = persona.buildPersona(ai.persona && ai.persona.custom, vars);
  const msgs = [{ role: 'system', content: sys }];

  const memoryOn = !(ai.persona && ai.persona.memory === false);
  if (memoryOn && memory && memory.data.summary) {
    msgs.push({
      role: 'system',
      content: '你和博士此前的对话摘要（供你参考，不要直接复述）：\n' + memory.data.summary,
    });
  }
  if (memoryOn && memory) {
    for (const t of memory.context(20)) msgs.push({ role: t.role, content: t.content });
  }
  msgs.push({ role: 'user', content: String(userText || '') });
  return msgs;
}

async function send({ cfg, memory, userText, vars, onDelta, signal }) {
  const p = activeProfile(cfg);
  if (!p) {
    const e = new Error('还没有配置 AI 服务商，右键进控制面板 → AI');
    e.code = 'NO_PROFILE';
    throw e;
  }
  const messages = buildMessages(cfg, memory, userText, vars);
  const promptTokens = usage.estimateMessages(messages);

  const r = await chatStream({
    baseUrl: p.baseUrl,
    apiKey: p.apiKey,
    model: p.model,
    messages,
    temperature: typeof p.temperature === 'number' ? p.temperature : 0.8,
    maxTokens: typeof p.maxTokens === 'number' ? p.maxTokens : 512,
    extraHeaders: p.extraHeaders,
    extraBody: p.extraBody,
    signal,
    onDelta: (d, full) => { if (onDelta) onDelta(d, full); },
  });

  const completionTokens = usage.estimate(r.text);
  const costCny = usage.cost(p.id, promptTokens, completionTokens);

  if (memory) {
    memory.push('user', userText);
    memory.push('assistant', r.text);
    memory.data.usage.calls = (memory.data.usage.calls || 0) + 1;
    memory.data.usage.prompt = (memory.data.usage.prompt || 0) + promptTokens;
    memory.data.usage.completion = (memory.data.usage.completion || 0) + completionTokens;
    memory.save();
  }

  return { text: r.text, promptTokens, completionTokens, costCny, profile: p.name || p.id };
}

module.exports = { send, activeProfile, profileList, buildMessages, testConnection };