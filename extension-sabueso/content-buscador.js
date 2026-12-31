// Botones en el buscador público: buscar solo, o enviar lo que la persona buscó.
(() => {
  if (document.getElementById('neg-sabueso')) return;
  const caja = document.createElement('div');
  caja.id = 'neg-sabueso';
  caja.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:320px;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:10px;font:13px sans-serif;color:#454545';
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.textContent = 'Buscar procesos nuevos';
  boton.style.cssText = 'background:#628E3A;color:#fff;border:0;border-radius:6px;padding:8px 14px;font-weight:700;cursor:pointer';
  const manual = document.createElement('button');
  manual.type = 'button';
  manual.textContent = 'Enviar lo que veo al panel';
  manual.style.cssText = 'display:block;margin-top:6px;background:#fff;color:#4F7330;border:1px solid #628E3A;border-radius:6px;padding:7px 14px;font-weight:700;cursor:pointer';
  const seguir = document.createElement('button');
  seguir.type = 'button';
  seguir.textContent = 'Ya lo resolví, continuar';
  seguir.style.cssText = manual.style.cssText;
  seguir.style.display = 'none';
  const estado = document.createElement('div');
  estado.style.marginTop = '6px';
  // En la página del captcha no se toca nada de SECOP: solo se avisa.
  const enCaptcha = /\/Public\/Common\/GoogleReCaptcha/i.test(location.pathname);
  if (enCaptcha) {
    caja.append(estado, seguir);
    caja.hidden = true;
  } else caja.append(boton, manual, estado, seguir);
  document.body.append(caja);

  const decir = (texto, rojo = false) => {
    caja.hidden = false;
    estado.textContent = texto;
    estado.style.color = rojo ? '#b91c1c' : '#454545';
  };
  // Cuando el panel guarda solo, la línea la arma la extensión (lib/linea.js).
  let reloj;
  const linea = (l) => {
    clearTimeout(reloj);
    boton.disabled = l.ocupado === true;
    decir(l.texto, l.rojo);
    if (l.si_no_llega) {
      reloj = setTimeout(() => { boton.disabled = false; decir(l.si_no_llega, true); }, 20000);
    }
  };
  const esperar = (si) => {
    seguir.style.display = si ? 'block' : 'none';
    manual.style.display = si ? 'none' : 'block';
    boton.style.display = si ? 'none' : '';
  };
  const pedirAyuda = (texto) => {
    // Que el aviso de «abre el panel» no tape el del captcha.
    clearTimeout(reloj);
    esperar(true);
    decir(texto, true);
  };
  const terminar = (r) => {
    if (r.motivo === 'esperando_captcha') return pedirAyuda(r.texto);
    esperar(false);
    boton.disabled = false;
    if (r.linea) linea(r.linea);
    else if (r.ok) decir(`Listo: ${r.procesos} filas enviadas al panel.`);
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

  manual.addEventListener('click', () => {
    manual.disabled = true;
    chrome.runtime.sendMessage({ tipo: 'enviar_visible' }, (r) => {
      manual.disabled = false;
      if (chrome.runtime.lastError || !r) return decir('No se pudo enviar: recarga la página y vuelve a intentarlo.', true);
      if (r.linea) linea(r.linea);
      else if (r.ok) decir(`Enviadas al panel las ${r.procesos} filas que se ven.`);
      else decir(r.texto, true);
    });
  });

  seguir.addEventListener('click', () => {
    chrome.runtime.sendMessage({ tipo: 'continuar' }, (r) => {
      if (chrome.runtime.lastError || !r) return;
      if (r.motivo === 'esperando_captcha') decir('Todavía veo el captcha: resuélvelo y sigo solo.', true);
    });
  });

  chrome.runtime.onMessage.addListener((m) => {
    if (m.tipo === 'captcha') pedirAyuda(m.texto);
    if (m.tipo === 'progreso') {
      esperar(false);
      boton.disabled = true;
      decir(m.automatico ? 'Buscando…' : `Buscando «${m.palabra}» (${m.numero} de ${m.total})…`);
    }
    if (m.tipo === 'fin') terminar(m);
    if (m.tipo === 'linea') linea(m);
  });

  chrome.runtime.sendMessage({ tipo: 'estado' }, (r) => {
    if (chrome.runtime.lastError || !r) return;
    if (r.esperando) {
      pedirAyuda(r.esperando);
    } else if (r.ocupado) {
      boton.disabled = true;
      decir(r.automatico ? 'Buscando…' : 'Buscando… no cierre ni use esta pestaña.');
    } else if (r.linea) {
      linea(r.linea);
    } else if (r.ultimo && Date.now() - r.ultimo.en < 120000) {
      // Un turno que falló apenas recargó la pestaña.
      terminar(r.ultimo);
    }
  });
})();
