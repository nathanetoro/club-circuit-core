// Sending channels. Each channel has a send() that returns { ok, status, detail }.
// In the preview every channel is SIMULATED. Once deployed, WhatsApp and SMS go through
// the server (POST /api/send), which holds the provider secrets; email is not connected.

const preview = () => !!(window.vibeops && window.vibeops.preview);

const simulated = label => async msg => ({
  ok: true,
  status: 'Sent (simulated)',
  detail: label + ' to ' + msg.to + ' was not really sent: this is the preview.'
});

async function viaServer(channel, msg) {
  try {
    const r = await fetch('/api/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, to: msg.to, body: msg.body, guest: msg.guestName }) });
    const j = await r.json().catch(() => ({}));
    if (!j.status) return { ok: false, status: 'Failed', detail: 'The server answered HTTP ' + r.status + '.' };
    return { ok: !!j.ok, status: j.status, detail: j.detail || '' };
  } catch (e) {
    return { ok: false, status: 'Failed', detail: 'Could not reach the server: ' + e.message };
  }
}

const provider = (label, channel) => msg => (preview() ? simulated(label)(msg) : viaServer(channel, msg));

export const channels = {
  whatsapp: { label: 'WhatsApp', recipientField: 'phone', connected: false, send: provider('WhatsApp message', 'whatsapp') },
  sms: { label: 'SMS', recipientField: 'phone', connected: false, send: provider('SMS', 'sms') },
  email: {
    label: 'Email', recipientField: 'email', connected: false,
    send: msg => (preview() ? simulated('Email')(msg) : Promise.resolve({ ok: false, status: 'Not connected', detail: 'Email sending is not connected yet.' }))
  }
};

export const channelList = Object.entries(channels);

// In the deployed app, ask the server which providers have their secrets set.
export async function loadProviderStatus() {
  if (preview()) return null;
  try {
    const r = await fetch('/api/status');
    if (!r.ok) return null;
    const s = await r.json();
    channels.whatsapp.connected = !!s.whatsapp;
    channels.sms.connected = !!s.sms;
    return s;
  } catch (e) {
    return null;
  }
}
