// Botón «Buscar procesos nuevos» en el buscador público.
(() => {
  if (document.getElementById('neg-sabueso')) return;
  const caja = document.createElement('div');
  caja.id = 'neg-sabueso';
  caja.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:320px;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:10px;font:13px sans-serif;color:#454545';
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.textContent = 'Buscar procesos nuevos';
  boton.style.cssText = 'background:#628E3A;color:#fff;border:0;border-radius:6px;padding:8px 14px;font-weight:700;cursor:pointer';
  const estado = document.createElement('div');
  estado.style.marginTop = '6px';
  caja.append(boton, estado);
  document.body.append(caja);

  const decir = (texto, rojo = false) => {
    estado.textContent = texto;
    estado.style.color = rojo ? '#b91c1c' : '#454545';
  };
  const terminar = (r) => {
    boton.disabled = false;
    if (r.ok) decir(`Listo: ${r.procesos} filas enviadas al panel.`);
    else decir(r.texto ?? 'La búsqueda falló.', true);
  };

  boton.addEventListener('click', () => {
    boton.disabled = true;
    decir('Buscando… no cierre ni use esta pestaña.');
    chrome.runtime.sendMessage({ tipo: 'iniciar_turno' }, (r) => {
      // La pestaña se recarga durante el turno; el resultado llega por 'fin'.
      if (!chrome.runtime.lastError && r) terminar(r);
    });
  });

  chrome.runtime.onMessage.addListener((m) => {
    if (m.tipo === 'progreso') {
      boton.disabled = true;
      decir(`Buscando «${m.palabra}» (${m.numero} de ${m.total})…`);
    }
    if (m.tipo === 'fin') terminar(m);
  });

  chrome.runtime.sendMessage({ tipo: 'estado' }, (r) => {
    if (chrome.runtime.lastError || !r) return;
    if (r.ocupado) {
      boton.disabled = true;
      decir('Buscando… no cierre ni use esta pestaña.');
    } else if (r.ultimo && Date.now() - r.ultimo.en < 120000) {
      // Un turno que falló apenas recargó la pestaña.
      terminar(r.ultimo);
    }
  });
})();
