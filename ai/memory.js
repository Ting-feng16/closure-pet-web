'use strict';

const fs = require('fs');

// 短期上下文 + 长期摘要。摘要用纯文本压缩，不额外调模型，避免偷偷花钱。
class Memory {
  constructor(file) {
    this.file = file;
    this.data = { summary: '', turns: [], usage: { calls: 0, prompt: 0, completion: 0 }, updated: 0 };
    this.load();
  }

  load() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (j && typeof j === 'object') {
        this.data.summary = String(j.summary || '');
        this.data.turns = Array.isArray(j.turns)
          ? j.turns.filter((t) => t && t.role && typeof t.content === 'string')
          : [];
        Object.assign(this.data.usage, j.usage || {});
        this.data.updated = j.updated || 0;
      }
    } catch (_) {}
    return this;
  }

  save() {
    this.data.updated = Date.now();
    try { fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); } catch (_) {}
  }

  push(role, content) {
    this.data.turns.push({ role, content: String(content || ''), at: Date.now() });
    this.trim();
    return this;
  }

  trim(maxTurns = 40) {
    if (this.data.turns.length <= maxTurns) return;
    const drop = this.data.turns.splice(0, this.data.turns.length - maxTurns);
    const line = drop
      .map((t) => (t.role === 'user' ? '博士：' : '我：') + String(t.content).replace(/\s+/g, ' ').slice(0, 50))
      .join('；');
    const merged = (this.data.summary ? this.data.summary + '\n' : '') + line;
    this.data.summary = merged.slice(-1200);
  }

  context(limit = 20) {
    return this.data.turns.slice(-limit);
  }

  clear() {
    this.data.summary = '';
    this.data.turns = [];
    this.save();
  }
}

module.exports = Memory;