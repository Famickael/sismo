// Nombre de personnes qui ont Sismo ouvert en ce moment (présence en temps réel, anonyme).
// Rien n'est stocké : chaque onglet ouvert se signale sous une clé tirée au hasard, oubliée à la fermeture.
// Projet Supabase gratuit partagé avec EI Studio. Si PRESENCE.url est vide, rien n'est chargé ni affiché. Pour changer de projet, renseigner l'adresse
// et sa clé publique, et ajouter l'hôte (wss://<projet>.supabase.co) à connect-src dans index.html.
const PRESENCE = { url: 'https://wjxyegigqvyvwspkzjoe.supabase.co', cle: 'sb_publishable_eEXZKyyFIk6jbQ6A8gWL0g_y04DJgmt', canal: 'sismo' };

function demarrer() {
  const zone = document.getElementById('presence');
  if (!zone || !PRESENCE.url || !PRESENCE.cle) return;
  const hote = new URL(PRESENCE.url).host;
  const cle = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const sujet = `realtime:${PRESENCE.canal}`;
  let presents = {};
  let ws = null, battement = null, ref = 0, attente = 2000;

  const afficher = () => {
    const n = Object.keys(presents).length;
    zone.textContent = n ? `${n} utilisateur${n > 1 ? 's' : ''}` : '';
    zone.hidden = !n;
    zone.title = n ? `${n} personne${n > 1 ? 's ont' : ' a'} Sismo ouvert en ce moment (vous compris). Aucune donnée n'est gardée.` : '';
  };
  const envoyer = (topic, event, payload) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ topic, event, payload, ref: String(++ref) })); };

  const connecter = () => {
    ws = new WebSocket(`wss://${hote}/realtime/v1/websocket?apikey=${encodeURIComponent(PRESENCE.cle)}&vsn=1.0.0`);
    ws.onopen = () => {
      attente = 2000;
      envoyer(sujet, 'phx_join', { config: { presence: { key: cle }, broadcast: { self: false } } });
      battement = setInterval(() => envoyer('phoenix', 'heartbeat', {}), 25000);
    };
    ws.onmessage = (m) => {
      let msg; try { msg = JSON.parse(m.data); } catch { return; }
      if (msg.topic !== sujet) return;
      if (msg.event === 'phx_reply' && msg.payload?.status === 'ok' && msg.ref === '1') {
        envoyer(sujet, 'presence', { type: 'presence', event: 'track', payload: {} });
      } else if (msg.event === 'presence_state') {
        presents = { ...(msg.payload || {}) }; afficher();
      } else if (msg.event === 'presence_diff') {
        for (const k of Object.keys(msg.payload?.joins || {})) presents[k] = true;
        for (const k of Object.keys(msg.payload?.leaves || {})) delete presents[k];
        afficher();
      }
    };
    ws.onclose = () => {
      clearInterval(battement); presents = {}; afficher(); ref = 0;
      setTimeout(connecter, attente); attente = Math.min(attente * 2, 60000);
    };
  };
  connecter();
}

demarrer();
