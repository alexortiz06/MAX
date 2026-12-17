/*
  devoluciones.js — módulo de devoluciones en caja
*/
(function () {
  const correctionFlowEnabled = !window.MAX_SETUP_EDITION ||
    window.MAX_SETUP_EDITION.features?.correctedReturns !== false;
  const FORMAS_REEMBOLSO = [
    'Efectivo',
    'Punto de venta',
    'Pago móvil',
    'Transferencia',
    'Efectivo $',
    'Cashea',
    'Biopago'
  ];
  function devFetch(path, opts) {
    if (typeof posFetch === 'function') return posFetch(path, opts);
    const base = (localStorage.getItem('serverBaseUrl') || '').replace(/\/$/, '');
    const url = path.startsWith('http') ? path : (base + path);
    return fetch(url, Object.assign({ credentials: 'include' }, opts || {}));
  }

  function setMsg(id, text, kind) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'dev-msg' + (kind ? ' ' + kind : '');
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtMoney(n) {
    return '$' + Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtBs(n) {
    return Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Bs';
  }

  function normalizeUnit(unit) {
    return String(unit || 'UNIDAD').trim().toUpperCase();
  }

  function isWeightOrVolume(unit) {
    return ['KILO', 'KG', 'LITRO', 'L'].includes(normalizeUnit(unit));
  }

  function unitLabel(unit) {
    const normalized = normalizeUnit(unit);
    if (normalized === 'KILO' || normalized === 'KG') return 'kg';
    if (normalized === 'LITRO' || normalized === 'L') return 'L';
    return 'unidad';
  }

  function calcRefundAmount(precioBase, ivaPct, devuelta, cantidad) {
    const baseAnterior = Math.round(precioBase * devuelta * 100) / 100;
    const baseAcumulada = Math.round(precioBase * (devuelta + cantidad) * 100) / 100;
    const ivaAnterior = Math.round(baseAnterior * ivaPct) / 100;
    const ivaAcumulado = Math.round(baseAcumulada * ivaPct) / 100;
    return (baseAcumulada - baseAnterior) + (ivaAcumulado - ivaAnterior);
  }

  function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function fmtQty(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return '0';
    if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
    return String(parseFloat(x.toFixed(6)));
  }

  function fmtQtyLabel(n, unidad) {
    const u = String(unidad || 'UNIDAD').toUpperCase();
    if (u === 'KILO' || u === 'KG') return Number(n || 0).toFixed(3) + ' kg';
    if (u === 'LITRO' || u === 'L') return Number(n || 0).toFixed(3) + ' L';
    if (u === 'CAJA') return fmtQty(n) + ' cajas';
    if (u === 'PAQUETE') return fmtQty(n) + ' paquetes';
    return fmtQty(n) + ' unidades';
  }

  function fmtFecha(v) {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v || '');
    return d.toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
  }

  function bindUi() {
    const panelDevoluciones = document.getElementById('panelDevoluciones');
    const formAcceso = document.getElementById('form-acceso-devoluciones');
    const inputCodigo = document.getElementById('claveDevoluciones');
    const btnBuscarVenta = document.getElementById('btnBuscarVentaDevolucion');
    const inputVenta = document.getElementById('devolucionNumeroVenta');
    const resultados = document.getElementById('ventasClienteDevolucion');

    if (formAcceso && inputCodigo && !formAcceso._devBound) {
      formAcceso._devBound = true;
      formAcceso.addEventListener('submit', async (event) => {
        event.preventDefault();
        const resultado = await handleDevolucionesBarcode(inputCodigo.value);
        if (resultado === false) {
          setMsg('devolucionLockMsg', 'Código de barras no válido.', 'err');
        } else if (resultado === true) {
          inputCodigo.value = '';
        }
      });
    }

    if (btnBuscarVenta && !btnBuscarVenta._devBound) {
      btnBuscarVenta._devBound = true;
      btnBuscarVenta.addEventListener('click', buscarVentasCliente);
    }
    if (inputVenta && !inputVenta._devBound) {
      inputVenta._devBound = true;
      inputVenta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          buscarVentasCliente();
        }
      });
    }
    if (resultados && !resultados._devBound) {
      resultados._devBound = true;
      resultados.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-dev-return]');
        if (!btn) return;
        const id = Number(btn.getAttribute('data-dev-return'));
        const max = Number(btn.getAttribute('data-dev-max'));
        const line = btn.closest('.dev-line');
        if (correctionFlowEnabled) {
          if (id && line) iniciarCorreccion(id, max, line, btn);
        } else {
          const method = line && line.querySelector('.dev-refund-method');
          if (id) procesarDevolucionAnterior(id, max, method ? method.value : '');
        }
      });
      resultados.addEventListener('input', (e) => {
        const input = e.target.closest('.dev-qty[data-iva]');
        if (!input) return;
        const line = input.closest('.dev-line');
        const preview = line && line.querySelector('.dev-refund');
        const precioBase = Number(input.getAttribute('data-base') || 0);
        const ivaPct = Number(input.getAttribute('data-iva') || 0);
        const devuelta = Number(input.getAttribute('data-returned') || 0);
        const qty = Number(input.value || 0);
        if (preview) {
          preview.textContent = fmtMoney(Math.max(0, calcRefundAmount(precioBase, ivaPct, devuelta, qty)));
        }
      });
    }

  }

  async function handleDevolucionesBarcode(rawCode) {
    const code = String(rawCode || '').trim();
    if (!code) return false;

    const wrap = document.getElementById('panelDevolucionesWrap');
    const acceso = document.getElementById('form-acceso-devoluciones');
    const panel = document.getElementById('panelDevoluciones');
    const inputVenta = document.getElementById('devolucionNumeroVenta');

    setMsg('devolucionLockMsg', 'Validando código…');
    try {
      const res = await devFetch('/api/devoluciones/validar-codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo_barras: code })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        if (wrap) wrap.style.display = 'flex';
        setMsg('devolucionLockMsg', 'Sesión de caja vencida. Vuelve a abrir el terminal.', 'err');
        return 'error';
      }
      if (!res.ok) {
        if (wrap) wrap.style.display = 'flex';
        setMsg('devolucionLockMsg', data.error || 'No se pudo validar el código de barras.', 'err');
        return 'error';
      }
      if (!data.ok) {
        setMsg('devolucionLockMsg', data.error || 'Código de barras no válido.', 'err');
        return false;
      }
      if (wrap) wrap.style.display = 'flex';
      if (acceso) acceso.style.display = 'none';
      if (panel) panel.style.display = 'block';
      setMsg('devolucionLockMsg', '');
      setMsg('devolucionMsg', '');
      setTimeout(() => { try { inputVenta && inputVenta.focus(); } catch (_) {} }, 50);
      return true;
    } catch (error) {
      setMsg('devolucionLockMsg', 'No se pudo validar el código. Revisa la conexión.', 'err');
      return 'error';
    }
  }

  async function buscarVentasCliente() {
    const inputVenta = document.getElementById('devolucionNumeroVenta');
    const contenedor = document.getElementById('ventasClienteDevolucion');
    if (!inputVenta || !contenedor) return;

    const idVentaNum = parseInt(String(inputVenta.value || '').trim(), 10);
    if (!idVentaNum || idVentaNum <= 0) {
      setMsg('devolucionMsg', 'Escribe el número de ticket.', 'err');
      return;
    }

    setMsg('devolucionMsg', 'Buscando ticket…');
    contenedor.innerHTML = '<div class="dev-empty"><strong>Buscando…</strong><span>Consultando la venta #' + idVentaNum + '</span></div>';

    try {
      const res = await devFetch('/api/devoluciones/venta?id_venta=' + encodeURIComponent(idVentaNum));
      const data = await res.json().catch(() => ({}));

      if (!res.ok && res.status === 401) {
        setMsg('devolucionMsg', 'Sesión de caja vencida. Vuelve a abrir el terminal.', 'err');
        contenedor.innerHTML = '';
        return;
      }
      if (data.error && !(data.ventas && data.ventas.length)) {
        setMsg('devolucionMsg', data.error, 'err');
        contenedor.innerHTML = '<div class="dev-empty"><strong>No encontrado</strong><span>' + escapeHtml(data.error) + '</span></div>';
        return;
      }
      if (!(data.ok && data.ventas && data.ventas.length)) {
        setMsg('devolucionMsg', 'No se encontró la venta.', 'err');
        contenedor.innerHTML = '<div class="dev-empty"><strong>Sin ticket</strong><span>No hay una venta con el número ' + idVentaNum + '.</span></div>';
        return;
      }

      contenedor.innerHTML = data.ventas.map((venta) => {
        const fuera = !!(venta.fuera_de_plazo);
        const horasRestantes = Number(venta.horas_restantes != null ? venta.horas_restantes : 0);
        const tiempoOk = !fuera && horasRestantes > 0;
        const pill = tiempoOk
          ? `<span class="dev-pill ok">${Math.max(1, Math.floor(horasRestantes))} h restantes</span>`
          : `<span class="dev-pill warn">Fuera de plazo (48 h)</span>`;
        const detalles = venta.detalles || [];
        const lineas = detalles.length
          ? detalles.map((det) => {
              const disponible = Number(det.disponible || 0);
              const precioBase = Number(det.precio_neto != null ? det.precio_neto : det.precio_unitario || 0);
              const ivaPct = Math.max(0, Number(venta.iva_porcentaje || 0));
              const precio = Math.round((precioBase * (1 + ivaPct / 100) + Number.EPSILON) * 100) / 100;
              const unidad = det.unidad_medida || 'UNIDAD';
              const talla = det.nombre_talla && det.nombre_talla !== '-' ? ` · Talla ${escapeHtml(det.nombre_talla)}` : '';
              const can = disponible > 0 && tiempoOk;
              const step = Math.abs(disponible - Math.round(disponible)) > 1e-9 ? '0.000001' : '1';
              const qtyVal = disponible > 0 ? fmtQty(disponible) : '1';
              const devuelta = Number(det.devuelta || 0);
              const refund = fmtMoney(calcRefundAmount(precioBase, ivaPct, devuelta, disponible > 0 ? disponible : 0));
              const precioLabel = ivaPct > 0
                ? `${fmtMoney(precioBase)} base + IVA ${ivaPct}% · ${fmtMoney(precio)} c/u`
                : `${fmtMoney(precio)} c/u`;
              const operationControls = correctionFlowEnabled
                ? `<button type="button" class="dev-btn dev-btn-ok" data-dev-return="${det.id_detalle}" data-dev-max="${disponible}" ${can ? '' : 'disabled'}>Continuar a caja</button>`
                : `<label class="dev-refund-method-wrap">
                    <span>Forma de reembolso</span>
                    <select class="dev-refund-method" aria-label="Forma de reembolso" ${can ? '' : 'disabled'}>
                      <option value="" selected disabled>Elige una forma</option>
                      ${FORMAS_REEMBOLSO.map((forma) => `<option value="${escapeHtml(forma)}">${escapeHtml(forma)}</option>`).join('')}
                    </select>
                  </label>
                  <button type="button" class="dev-btn dev-btn-ok" data-dev-return="${det.id_detalle}" data-dev-max="${disponible}" ${can ? '' : 'disabled'}>Devolver</button>`;
              return `<div class="dev-line ${can ? '' : 'is-off'}"
                data-dev-line
                data-detail-id="${Number(det.id_detalle)}"
                data-product-id="${Number(det.id_producto)}"
                data-size-id="${det.id_talla == null ? '' : Number(det.id_talla)}"
                data-available="${disponible}"
                data-price-base="${precioBase}"
                data-unit="${escapeHtml(unidad)}"
                data-product-name="${escapeHtml(det.nombre_producto || 'Producto')}"
                data-size-name="${escapeHtml(det.nombre_talla && det.nombre_talla !== '-' ? det.nombre_talla : '')}">
                <div>
                  <div class="dev-line-name">${escapeHtml(det.nombre_producto || 'Producto')}</div>
                  <div class="dev-line-meta">Vendidas ${fmtQtyLabel(det.cantidad, unidad)}${talla} · Disponibles ${fmtQtyLabel(disponible, unidad)} · ${precioLabel}</div>
                </div>
                <div class="dev-line-actions">
                  <div class="dev-refund-box">
                    <span>${correctionFlowEnabled ? 'Valor a devolver' : 'Reembolso'}</span>
                    <strong class="dev-refund">${can ? refund : '—'}</strong>
                  </div>
                  <input class="dev-qty" id="devQty-${det.id_detalle}" type="number" min="${step}" max="${disponible || 1}" step="${step}" value="${qtyVal}" data-base="${precioBase}" data-iva="${ivaPct}" data-returned="${devuelta}" data-unit="${escapeHtml(unidad)}" ${can ? '' : 'disabled'}>
                  ${operationControls}
                </div>
              </div>`;
            }).join('')
          : '<div class="dev-empty"><strong>Sin productos</strong><span>Esta venta no tiene líneas para devolver.</span></div>';
        return `<article class="dev-ticket ${tiempoOk ? '' : 'is-late'}" data-sale-id="${Number(venta.id_venta)}">
          <div class="dev-ticket-head">
            <div>
              <strong>Ticket #${venta.id_venta}</strong>
              <div class="dev-line-meta">${fmtFecha(venta.fecha_hora)} · Total ${fmtMoney(venta.total_venta)}</div>
            </div>
            ${pill}
          </div>
          ${lineas}
        </article>`;
      }).join('');

      if (data.fuera_de_plazo || (data.ventas[0] && data.ventas[0].fuera_de_plazo)) {
        setMsg('devolucionMsg', 'Ticket encontrado, pero ya pasaron 48 horas. No se puede devolver.', 'err');
      } else {
        setMsg('devolucionMsg', correctionFlowEnabled
          ? 'Ticket encontrado. Indica la cantidad y continúa a caja.'
          : 'Ticket encontrado. Elige cantidad y confirma.', 'ok');
      }
    } catch (error) {
      setMsg('devolucionMsg', 'Error al buscar: ' + (error.message || 'conexión'), 'err');
      contenedor.innerHTML = '<div class="dev-empty"><strong>Sin conexión</strong><span>No se pudo consultar el servidor.</span></div>';
    }
  }

  async function procesarDevolucionAnterior(idDetalle, cantidadMax, formaReembolso) {
    const qtyEl = document.getElementById('devQty-' + idDetalle);
    const cantidad = parseFloat(qtyEl ? qtyEl.value : cantidadMax);
    const max = Number(cantidadMax || 0);
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > max + 1e-9) {
      setMsg('devolucionMsg', 'Cantidad inválida. Máximo: ' + fmtQty(max), 'err');
      return;
    }
    if (!FORMAS_REEMBOLSO.includes(formaReembolso)) {
      setMsg('devolucionMsg', 'Selecciona la forma en que entregarás el reembolso.', 'err');
      return;
    }
    const confirmed = await (typeof maxConfirm === 'function'
      ? maxConfirm('¿Devolver ' + fmtQty(cantidad) + ' de este producto y reembolsar al cliente?', { title: 'Confirmar devolución', okText: 'Devolver' })
      : Promise.resolve(true));
    if (!confirmed) return;

    setMsg('devolucionMsg', 'Procesando devolución…');
    try {
      const tasa = window._caja && typeof window._caja.getTasa === 'function'
        ? Number(await window._caja.getTasa())
        : 0;
      if (!(tasa > 0)) throw new Error('No hay una tasa válida para registrar el reembolso.');
      const res = await devFetch('/api/devoluciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_detalle: idDetalle, cantidad, forma_reembolso: formaReembolso, tasa_dolar: tasa })
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok) {
        const amount = formaReembolso === 'Efectivo $'
          ? fmtMoney(data.monto_reembolsado)
          : Number(data.monto_reembolsado_bs || 0).toLocaleString('es-VE', { maximumFractionDigits: 0 }) + ' Bs';
        setMsg('devolucionMsg', `Listo. Reembolso de ${amount} por ${formaReembolso}. El inventario ya se restauró.`, 'ok');
        buscarVentasCliente();
        if (Array.isArray(data.stock_updates) && typeof applyStockUpdates === 'function') {
          applyStockUpdates(data.stock_updates);
        } else if (typeof loadProductosForCaja === 'function') {
          loadProductosForCaja().catch(() => {});
        }
        if (typeof window.cargarProductos === 'function') window.cargarProductos();
      } else {
        setMsg('devolucionMsg', data.error || 'No se pudo registrar la devolución', 'err');
      }
    } catch (error) {
      setMsg('devolucionMsg', error.message || 'Error de conexión al devolver', 'err');
    }
  }

  async function iniciarCorreccion(idDetalle, cantidadMax, line, button) {
    const qtyEl = document.getElementById('devQty-' + idDetalle);
    const cantidad = Number(qtyEl ? qtyEl.value : cantidadMax);
    const max = Number(cantidadMax || 0);
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > max + 1e-9) {
      setMsg('devolucionMsg', 'Cantidad inválida. Máximo: ' + fmtQty(max), 'err');
      return;
    }
    const buttonText = button ? button.textContent : '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Pasando a caja…';
    }
    setMsg('devolucionMsg', 'Preparando la operación y abriendo caja…');
    try {
      let tasa = window._caja && typeof window._caja.getTasaState === 'function'
        ? Number(window._caja.getTasaState().price || 0)
        : 0;
      if (!(tasa > 0) && window._caja && typeof window._caja.getTasa === 'function') {
        let timeoutId;
        try {
          tasa = Number(await Promise.race([
            window._caja.getTasa(),
            new Promise((_, reject) => {
              timeoutId = setTimeout(() => reject(new Error('La tasa está tardando demasiado. Revisa la conexión e intenta de nuevo.')), 10000);
            })
          ]));
        } finally {
          clearTimeout(timeoutId);
        }
      }
      if (!(tasa > 0)) throw new Error('No hay una tasa válida para calcular la corrección.');
      const input = line.querySelector('.dev-qty[data-iva]');
      if (!input) throw new Error('No se pudieron leer los precios e impuestos de la devolución.');
      const returnedAmount = calcRefundAmount(
        Number(input.dataset.base || 0),
        Number(input.dataset.iva || 0),
        Number(input.dataset.returned || 0),
        cantidad
      );
      const ticket = line.closest('.dev-ticket');
      const retainedLines = Array.from(ticket ? ticket.querySelectorAll('[data-dev-line]') : [])
        .flatMap((invoiceLine) => {
          const available = Number(invoiceLine.dataset.available || 0);
          const returned = Number(invoiceLine.dataset.detailId) === Number(idDetalle) ? cantidad : 0;
          const remaining = Math.max(0, available - returned);
          if (remaining <= 1e-9) return [];
          const productName = invoiceLine.dataset.productName || 'Producto';
          const sizeName = invoiceLine.dataset.sizeName;
          return [{
            id_detalle: Number(invoiceLine.dataset.detailId),
            id_producto: Number(invoiceLine.dataset.productId),
            id_talla: invoiceLine.dataset.sizeId ? Number(invoiceLine.dataset.sizeId) : null,
            cantidad: remaining,
            precio_unitario: Number(invoiceLine.dataset.priceBase || 0),
            unidad_medida: invoiceLine.dataset.unit || 'UNIDAD',
            nombre: sizeName ? `${productName} · Talla ${sizeName}` : productName
          }];
        });
      const selectedRowName = line.dataset.productName || 'Producto devuelto';
      const selectedSize = line.dataset.sizeName;
      const returnUnit = input.dataset.unit || 'UNIDAD';
      const prepared = {
        id_detalle: Number(idDetalle),
        id_venta: Number(ticket && ticket.dataset.saleId || 0),
        cantidad,
        monto_usd: returnedAmount,
        iva_porcentaje: Number(input.dataset.iva || 0),
        tasa_dolar: tasa,
        nombre: selectedSize ? `${selectedRowName} · Talla ${selectedSize}` : selectedRowName,
        unidad: unitLabel(returnUnit),
        invoiceItems: retainedLines
      };
      if (!window._caja || typeof window._caja.startReturnCorrection !== 'function' ||
          !(await window._caja.startReturnCorrection(prepared))) {
        setMsg('devolucionMsg', 'No se pudo pasar la operación al carrito de caja.', 'err');
      }
    } catch (error) {
      setMsg('devolucionMsg', error.message || 'No se pudo calcular la liquidación.', 'err');
    } finally {
      if (button && button.isConnected) {
        button.disabled = false;
        button.textContent = buttonText;
      }
    }
  }

  async function procesarDevolucion(idDetalle, cantidadMax) {
    const button = document.querySelector(`[data-dev-return="${Number(idDetalle)}"]`);
    const line = button && button.closest('.dev-line');
    if (!line) return;
    if (correctionFlowEnabled) return iniciarCorreccion(idDetalle, cantidadMax, line, button);
    const method = line.querySelector('.dev-refund-method');
    return procesarDevolucionAnterior(idDetalle, cantidadMax, method ? method.value : '');
  }

  window.buscarVentasCliente = buscarVentasCliente;
  window.procesarDevolucion = procesarDevolucion;
  window.handleDevolucionesBarcode = handleDevolucionesBarcode;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindUi);
  } else {
    bindUi();
  }
})();
