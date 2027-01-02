// Puente entre la extensión y la página del panel (mismo origen, window.postMessage).
(() => {
  if (window.__negSabuesoPuente) return;
  window.__negSabuesoPuente = true;

  const AL_EXTENSION = [
    'NEG_SABUESO_PANEL_LISTO_V1',
    'NEG_SABUESO_ACUSE_V1',
    'NEG_SABUESO_CONFIG_V1',
    'NEG_SABUESO_PEDIR_FICHAS_V1',
    'NEG_SABUESO_GUARDADO_V1',
  ];

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    if (!AL_EXTENSION.includes(e.data?.type)) return;
    chrome.runtime.sendMessage({ tipo: 'del_panel', mensaje: e.data });
  });

  chrome.runtime.onMessage.addListener((m, _remitente, responder) => {
    if (m.tipo !== 'al_panel') return;
    window.postMessage(m.mensaje, location.origin);
    responder(true);
  });

  // Por si el panel ya estaba escuchando antes de que cargara este puente.
  chrome.runtime.sendMessage({ tipo: 'del_panel', mensaje: { type: 'NEG_SABUESO_PANEL_LISTO_V1' } });
})();
