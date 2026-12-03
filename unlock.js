'use strict';

const gate = document.querySelector('#pages-gate');
const code = gate.querySelector('#gate-code');
const button = gate.querySelector('button');
const status = gate.querySelector('#gate-status');
const readLinkKey = () => location.hash.slice(1);
let submitting = false;
let encryptedGift;

async function unlock(passcode, linkKey) {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey(
    'raw', encoder.encode(linkKey + ':' + passcode), 'PBKDF2', false, ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encryptedGift.subarray(0, 16), iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: encryptedGift.subarray(16, 28) }, key, encryptedGift.subarray(28)
  );
}

function openGift(plain) {
  const shell = document.querySelector('#gift-shell').content.cloneNode(true);
  const data = document.createElement('script');
  data.id = 'gift-data';
  data.type = 'application/json';
  data.textContent = new TextDecoder().decode(plain);
  document.body.replaceChildren(shell, data);

  const player = document.createElement('script');
  player.src = './gift.js';
  document.body.append(player);
}

function syncGateAvailability() {
  if (!gate.isConnected || submitting) return;
  let message = '';
  if (!/^[A-Za-z0-9_-]{32}$/.test(readLinkKey())) {
    message = '请用收到的完整礼物链接打开此页。';
  } else if (!globalThis.crypto?.subtle) {
    message = '请用手机浏览器打开礼物的 HTTPS 链接。';
  }
  code.disabled = button.disabled = Boolean(message);
  status.textContent = message;
}

syncGateAvailability();
window.addEventListener('hashchange', syncGateAvailability);
gate.querySelector('form').addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting || button.disabled) return;
  submitting = true;
  button.disabled = true;
  status.textContent = '正在打开礼物…';
  const linkKey = readLinkKey();
  const passcode = code.value.trim();
  try {
    if (!encryptedGift) {
      const response = await fetch('./gift.enc', { signal: AbortSignal.timeout?.(20000) });
      if (!response.ok) throw new Error('Could not load the encrypted gift');
      encryptedGift = new Uint8Array(await response.arrayBuffer());
    }
  } catch {
    submitting = false;
    syncGateAvailability();
    if (!button.disabled) status.textContent = '礼物还没下载完。请检查网络，再试一次。';
    return;
  }
  let plain;
  try {
    plain = await unlock(passcode, linkKey);
  } catch {
    submitting = false;
    syncGateAvailability();
    if (!button.disabled) {
      status.textContent = '口令不对，或链接不完整。请再试一次。';
      code.select();
    }
    return;
  }
  openGift(plain);
});
