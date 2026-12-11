'use strict';

// 粗略 token 估算：中文按字数，英文按 4 字符 1 token
function estimate(text) {
  const s = String(text || '');
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) cjk++;
    else other++;
  }
  return Math.ceil(cjk + other / 4);
}

function estimateMessages(messages) {
  let n = 0;
  for (const m of messages || []) n += estimate(m && m.content) + 4;
  return n;
}

// 按常见价格粗略折算，只用于"这次大概花了多少钱"的提示，不保证精确
const PRICE = {
  deepseek: { in: 0.001, out: 0.002 },
  default: { in: 0.002, out: 0.006 },
};

function cost(profileId, promptTokens, completionTokens) {
  const p = PRICE[profileId] || PRICE.default;
  const cny = (promptTokens / 1000) * p.in + (completionTokens / 1000) * p.out;
  return Math.round(cny * 10000) / 10000;
}

module.exports = { estimate, estimateMessages, cost };