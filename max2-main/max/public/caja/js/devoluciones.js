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
  const productosCambioPorDetalle = new Map();
  const articulosCambioPorDetalle = new Map();
  let pendingCorrection = null;
  let searchTimer = null;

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

  function createRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
      const random = Math.floor(Math.random() * 16);
      return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
    });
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
          if (id && line) iniciarCorreccion(id, max, line);
        } else {
          const method = line && line.querySelector('.dev-refund-method');
          if (id) procesarDevolucionAnterior(id, max, method ? method.value : '');
        }
      });
      resultados.addEventListener('click', (e) => {
        const addButton = e.target.closest('[data-dev-product-add]');
        if (addButton) {
          agregarProductoCambio(addButton.closest('.dev-line'));
          return;
        }
        const removeButton = e.target.closest('[data-dev-product-remove]');
        if (removeButton) {
          quitarProductoCambio(removeButton.closest('.dev-line'), Number(removeButton.dataset.devProductRemove));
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
          const mode = line && line.querySelector('.dev-operation')?.value;
          preview.textContent = mode === 'CAMBIO'
            ? `Valor devuelto: ${fmtMoney(Math.max(0, calcRefundAmount(precioBase, ivaPct, devuelta, qty)))}`
            : fmtMoney(Math.max(0, calcRefundAmount(precioBase, ivaPct, devuelta, qty)));
        }
      });
      resultados.addEventListener('change', (e) => {
        const mode = e.target.closest('.dev-operation');
        if (mode) {
          const line = mode.closest('.dev-line');
          const exchange = line && line.querySelector('.dev-exchange');
          const preview = line && line.querySelector('.dev-refund');
          if (exchange) exchange.style.display = mode.value === 'CAMBIO' ? 'grid' : 'none';
          if (preview && mode.value === 'CAMBIO' && !preview.textContent.startsWith('Valor devuelto:')) {
            preview.textContent = `Valor devuelto: ${preview.textContent}`;
          } else if (preview && mode.value !== 'CAMBIO') {
            preview.textContent = preview.textContent.replace(/^Valor devuelto:\s*/, '');
          }
          return;
        }
        const product = e.target.closest('.dev-product-select');
        if (product) actualizarTallasCambio(product.closest('.dev-line'));
      });
      resultados.addEventListener('input', (e) => {
        const search = e.target.closest('.dev-product-search');
        if (!search) return;
        clearTimeout(searchTimer);
        const line = search.closest('.dev-line');
        const query = search.value.trim();
        searchTimer = setTimeout(() => buscarProductosCambio(line, query), 250);
      });
    }

    const settlementModal = document.getElementById('devSettlementModal');
    const settlementConfirm = document.getElementById('devSettlementConfirm');
    const settlementCancel = document.getElementById('devSettlementCancel');
    const settlementClose = document.getElementById('devSettlementClose');
    if (settlementConfirm && !settlementConfirm._devBound) {
      settlementConfirm._devBound = true;
      settlementConfirm.addEventListener('click', confirmarCorreccion);
    }
    [settlementCancel, settlementClose].forEach((button) => {
      if (!button || button._devBound) return;
      button._devBound = true;
      button.addEventListener('click', cerrarLiquidacion);
    });
    if (settlementModal && !settlementModal._devBound) {
      settlementModal._devBound = true;
      settlementModal.addEventListener('click', (event) => {
        if (event.target === settlementModal) cerrarLiquidacion();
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
                ? `<label class="dev-refund-method-wrap">
                    <span>Tipo de operación</span>
                    <select class="dev-refund-method dev-operation" aria-label="Tipo de operación" ${can ? '' : 'disabled'}>
                      <option value="DEVOLUCION">Devolver y reembolsar</option>
                      <option value="CAMBIO">Cambiar por otro producto</option>
                    </select>
                  </label>
                  <button type="button" class="dev-btn dev-btn-ok" data-dev-return="${det.id_detalle}" data-dev-max="${disponible}" ${can ? '' : 'disabled'}>Continuar</button>
                  <div class="dev-exchange" style="display:none;">
                    <label class="dev-refund-method-wrap">
                      <span>Buscar producto para el cambio</span>
                      <input class="dev-input dev-product-search" type="search" placeholder="Escribe nombre, marca o código" autocomplete="off" ${can ? '' : 'disabled'}>
                    </label>
                    <select class="dev-refund-method dev-product-select" aria-label="Producto para el cambio" ${can ? '' : 'disabled'}>
                      <option value="">Busca y selecciona un producto</option>
                    </select>
                    <select class="dev-refund-method dev-size-select" aria-label="Talla del producto" style="display:none;" ${can ? '' : 'disabled'}>
                      <option value="">Selecciona talla</option>
                    </select>
                    <input class="dev-qty dev-product-qty" type="number" min="${step}" step="${step}" value="1" aria-label="Cantidad de producto nuevo" ${can ? '' : 'disabled'}>
                    <label class="dev-refund-method-wrap dev-product-amount-wrap" style="display:none;">
                      <span>Monto que desea llevar en Bs (IVA incluido)</span>
                      <input class="dev-input dev-product-amount-bs" type="number" min="0.01" step="0.01" placeholder="Ej. 2000" ${can ? '' : 'disabled'}>
                      <small class="dev-product-amount-preview" aria-live="polite"></small>
                    </label>
                    <button type="button" class="dev-btn" data-dev-product-add ${can ? '' : 'disabled'}>Agregar producto</button>
                    <div class="dev-exchange-items" data-dev-exchange-items></div>
                  </div>`
                : `<label class="dev-refund-method-wrap">
                    <span>Forma de reembolso</span>
                    <select class="dev-refund-method" aria-label="Forma de reembolso" ${can ? '' : 'disabled'}>
                      <option value="" selected disabled>Elige una forma</option>
                      ${FORMAS_REEMBOLSO.map((forma) => `<option value="${escapeHtml(forma)}">${escapeHtml(forma)}</option>`).join('')}
                    </select>
                  </label>
                  <button type="button" class="dev-btn dev-btn-ok" data-dev-return="${det.id_detalle}" data-dev-max="${disponible}" ${can ? '' : 'disabled'}>Devolver</button>`;
              return `<div class="dev-line ${can ? '' : 'is-off'}">
                <div>
                  <div class="dev-line-name">${escapeHtml(det.nombre_producto || 'Producto')}</div>
                  <div class="dev-line-meta">Vendidas ${fmtQtyLabel(det.cantidad, unidad)}${talla} · Disponibles ${fmtQtyLabel(disponible, unidad)} · ${precioLabel}</div>
                </div>
                <div class="dev-line-actions">
                  <div class="dev-refund-box">
                    <span>${correctionFlowEnabled ? 'Valor a devolver' : 'Reembolso'}</span>
                    <strong class="dev-refund">${can ? refund : '—'}</strong>
                  </div>
                  <input class="dev-qty" id="devQty-${det.id_detalle}" type="number" min="${step}" max="${disponible || 1}" step="${step}" value="${qtyVal}" data-base="${precioBase}" data-iva="${ivaPct}" data-returned="${devuelta}" ${can ? '' : 'disabled'}>
                  ${operationControls}
                </div>
              </div>`;
            }).join('')
          : '<div class="dev-empty"><strong>Sin productos</strong><span>Esta venta no tiene líneas para devolver.</span></div>';
        return `<article class="dev-ticket ${tiempoOk ? '' : 'is-late'}">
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
        setMsg('devolucionMsg', 'Ticket encontrado. Elige cantidad y confirma.', 'ok');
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

  async function buscarProductosCambio(line, query) {
    if (!line || query.length < 2) return;
    const select = line.querySelector('.dev-product-select');
    if (!select) return;
    try {
      const res = await devFetch('/api/productos?q=' + encodeURIComponent(query));
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.productos)) {
        throw new Error(data.error || 'No se pudo consultar el catálogo.');
      }
      const ivaPct = Math.max(0, Number(line.querySelector('.dev-qty[data-iva]')?.dataset.iva || 0));
      const detailId = Number(line.querySelector('[data-dev-return]')?.dataset.devReturn);
      productosCambioPorDetalle.set(detailId, new Map(data.productos.map((product) => [Number(product.id_producto), product])));
      select.innerHTML = '<option value="">Selecciona un producto</option>' + data.productos.map((product) => {
        const unit = normalizeUnit(product.unidad_medida);
        const unitPriceLabel = isWeightOrVolume(unit) ? ` / ${unitLabel(unit)}` : ' c/u';
        const price = Number(product.precio_venta);
        const priceLabel = ivaPct > 0
          ? `${fmtMoney(price)} base + IVA ${ivaPct}% · ${fmtMoney(price * (1 + ivaPct / 100))}${unitPriceLabel}`
          : `${fmtMoney(price)}${unitPriceLabel}`;
        const label = `${product.marca ? product.marca + ' - ' : ''}${product.nombre} · ${priceLabel}`;
        return `<option value="${Number(product.id_producto)}">${escapeHtml(label)}</option>`;
      }).join('');
      if (!data.productos.length) select.innerHTML = '<option value="">No hay coincidencias</option>';
    } catch (error) {
      setMsg('devolucionMsg', error.message || 'No se pudo buscar el producto del cambio.', 'err');
    }
  }

  function actualizarTallasCambio(line) {
    if (!line) return;
    const productId = Number(line.querySelector('.dev-product-select')?.value);
    const detailId = Number(line.querySelector('[data-dev-return]')?.dataset.devReturn);
    const product = productosCambioPorDetalle.get(detailId)?.get(productId);
    const sizeSelect = line.querySelector('.dev-size-select');
    const amountWrap = line.querySelector('.dev-product-amount-wrap');
    const quantityInput = line.querySelector('.dev-product-qty');
    const amountInput = line.querySelector('.dev-product-amount-bs');
    const preview = line.querySelector('.dev-product-amount-preview');
    const amountMode = product && isWeightOrVolume(product.unidad_medida);
    if (amountWrap) amountWrap.style.display = amountMode ? 'grid' : 'none';
    if (quantityInput) quantityInput.style.display = amountMode ? 'none' : '';
    if (amountInput && !amountMode) amountInput.value = '';
    if (preview) preview.textContent = '';
    if (!sizeSelect) return;
    if (!product || !Array.isArray(product.tallas) || !product.tallas.length) {
      sizeSelect.style.display = 'none';
      sizeSelect.innerHTML = '<option value="">Sin talla</option>';
      return;
    }
    sizeSelect.style.display = '';
    sizeSelect.innerHTML = '<option value="">Selecciona talla</option>' + product.tallas.map((size) =>
      `<option value="${Number(size.id_talla)}">${escapeHtml(size.nombre)} · Stock ${fmtQty(size.cantidad)}</option>`
    ).join('');
  }

  function renderArticulosCambio(line) {
    if (!line) return;
    const detailId = Number(line.querySelector('[data-dev-return]')?.dataset.devReturn);
    const items = articulosCambioPorDetalle.get(detailId) || [];
    const target = line.querySelector('[data-dev-exchange-items]');
    if (!target) return;
    const ivaPct = Math.max(0, Number(line.querySelector('.dev-qty[data-iva]')?.dataset.iva || 0));
    target.innerHTML = items.length
      ? items.map((item, index) => {
          const isMeasured = isWeightOrVolume(item.unidad_medida);
          const description = isMeasured
            ? `${escapeHtml(item.nombre)} · ${fmtQty(item.cantidad)} ${unitLabel(item.unidad_medida)} por ${fmtBs(item.monto_bs)}`
            : `${escapeHtml(item.nombre)} · ${fmtQty(item.cantidad)} × ${fmtMoney(item.precio_unitario * (1 + ivaPct / 100))} c/u con IVA`;
          const itemBase = roundMoney(item.cantidad * item.precio_unitario);
          const itemTotal = roundMoney(itemBase + roundMoney(itemBase * ivaPct / 100));
          const total = isMeasured ? fmtBs(item.monto_bs_calculado) : fmtMoney(itemTotal);
          return `<div class="dev-exchange-item">
            <span>${description}</span>
            <strong>${total}</strong>
            <button type="button" class="dev-btn" data-dev-product-remove="${index}" aria-label="Quitar producto">Quitar</button>
          </div>`;
        }).join('')
      : '<span class="dev-line-meta">Aún no agregas productos al cambio.</span>';
  }

  async function agregarProductoCambio(line) {
    if (!line) return;
    const detailId = Number(line.querySelector('[data-dev-return]')?.dataset.devReturn);
    const productId = Number(line.querySelector('.dev-product-select')?.value);
    const product = productosCambioPorDetalle.get(detailId)?.get(productId);
    const sizeSelect = line.querySelector('.dev-size-select');
    const sizeId = sizeSelect && sizeSelect.style.display !== 'none'
      ? Number(sizeSelect.value) || null
      : null;
    const amountMode = isWeightOrVolume(product && product.unidad_medida);
    const unitPrice = Number(product && product.precio_venta);
    let quantity;
    let amountBs = null;
    let amountBsCalculated = null;
    if (!product) {
      setMsg('devolucionMsg', 'Busca y selecciona el producto que recibirá el cliente.', 'err');
      return;
    }
    if (Array.isArray(product.tallas) && product.tallas.length && !sizeId) {
      setMsg('devolucionMsg', 'Selecciona la talla del producto de cambio.', 'err');
      return;
    }
    if (!(unitPrice > 0) || !Number.isFinite(unitPrice)) {
      setMsg('devolucionMsg', 'El producto no tiene un precio de venta válido.', 'err');
      return;
    }
    if (amountMode) {
      amountBs = Number(line.querySelector('.dev-product-amount-bs')?.value);
      if (!Number.isFinite(amountBs) || amountBs <= 0) {
        setMsg('devolucionMsg', 'Indica el monto en bolívares que quiere llevar el cliente.', 'err');
        return;
      }
      try {
        const tasa = window._caja && typeof window._caja.getTasa === 'function'
          ? Number(await window._caja.getTasa())
          : 0;
        if (!(tasa > 0)) throw new Error('No hay una tasa de cambio válida para calcular el peso o volumen.');
        const originalLine = line.querySelector('.dev-qty[data-iva]');
        const ivaPct = Math.max(0, Number(originalLine && originalLine.dataset.iva || 0));
        quantity = Math.floor(
          (amountBs / (tasa * unitPrice * (1 + ivaPct / 100))) * 1_000_000
        ) / 1_000_000;
        if (!(quantity > 0) || !Number.isFinite(quantity)) {
          throw new Error('El monto indicado es demasiado pequeño para calcular una cantidad válida.');
        }
        amountBsCalculated = Number((quantity * unitPrice * (1 + ivaPct / 100) * tasa).toFixed(2));
        if (!(amountBsCalculated > 0)) {
          throw new Error('El monto indicado es demasiado pequeño para generar una factura válida.');
        }
        const preview = line.querySelector('.dev-product-amount-preview');
        if (preview) preview.textContent = `Equivale a ${fmtQty(quantity)} ${unitLabel(product.unidad_medida)}; total calculado ${fmtBs(amountBsCalculated)}.`;
      } catch (error) {
        setMsg('devolucionMsg', error.message || 'No se pudo calcular la cantidad del producto.', 'err');
        return;
      }
    } else {
      quantity = Number(line.querySelector('.dev-product-qty')?.value);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setMsg('devolucionMsg', 'Indica una cantidad válida para el producto de cambio.', 'err');
        return;
      }
    }
    const items = articulosCambioPorDetalle.get(detailId) || [];
    items.push({
      id_producto: Number(product.id_producto),
      id_talla: sizeId,
      ...(amountMode
        ? { monto_bs: amountBs, monto_bs_calculado: amountBsCalculated }
        : {}),
      cantidad: quantity,
      precio_unitario: unitPrice,
      unidad_medida: normalizeUnit(product.unidad_medida),
      nombre: `${product.marca ? product.marca + ' - ' : ''}${product.nombre}${sizeId ? ` · ${sizeSelect.selectedOptions[0].textContent.split(' · ')[0]}` : ''}`
    });
    articulosCambioPorDetalle.set(detailId, items);
    renderArticulosCambio(line);
    setMsg('devolucionMsg', '');
  }

  function quitarProductoCambio(line, index) {
    if (!line) return;
    const detailId = Number(line.querySelector('[data-dev-return]')?.dataset.devReturn);
    const items = articulosCambioPorDetalle.get(detailId) || [];
    items.splice(index, 1);
    articulosCambioPorDetalle.set(detailId, items);
    renderArticulosCambio(line);
  }

  async function iniciarCorreccion(idDetalle, cantidadMax, line) {
    const qtyEl = document.getElementById('devQty-' + idDetalle);
    const cantidad = Number(qtyEl ? qtyEl.value : cantidadMax);
    const max = Number(cantidadMax || 0);
    const tipo = line.querySelector('.dev-operation')?.value || 'DEVOLUCION';
    const itemsCambio = articulosCambioPorDetalle.get(Number(idDetalle)) || [];
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > max + 1e-9) {
      setMsg('devolucionMsg', 'Cantidad inválida. Máximo: ' + fmtQty(max), 'err');
      return;
    }
    if (tipo === 'CAMBIO' && !itemsCambio.length) {
      setMsg('devolucionMsg', 'Agrega al menos un producto nuevo para procesar el cambio.', 'err');
      return;
    }
    try {
      const tasa = window._caja && typeof window._caja.getTasa === 'function'
        ? Number(await window._caja.getTasa())
        : 0;
      if (!(tasa > 0)) throw new Error('No hay una tasa válida para calcular la corrección.');
      const input = line.querySelector('.dev-qty[data-iva]');
      if (!input) throw new Error('No se pudieron leer los precios e impuestos de la devolución.');
      const returnedAmount = calcRefundAmount(
        Number(input.dataset.base || 0),
        Number(input.dataset.iva || 0),
        Number(input.dataset.returned || 0),
        cantidad
      );
      const replacementBase = roundMoney(itemsCambio.reduce(
        (sum, item) => sum + item.precio_unitario * item.cantidad,
        0
      ));
      const replacementIva = roundMoney(replacementBase * Number(input.dataset.iva || 0) / 100);
      const replacementTotal = roundMoney(replacementBase + replacementIva);
      const difference = roundMoney((tipo === 'CAMBIO' ? replacementTotal : 0) - returnedAmount);
      if (![returnedAmount, replacementBase, replacementTotal, difference].every(Number.isFinite)) {
        throw new Error('No se pudo calcular un saldo válido para el cambio. Revisa los productos y cantidades.');
      }
      pendingCorrection = {
        id_detalle: Number(idDetalle),
        cantidad,
        tipo_operacion: tipo,
        items_cambio: tipo === 'CAMBIO' ? itemsCambio.map((item) => ({
          id_producto: item.id_producto,
          id_talla: item.id_talla,
          ...(item.monto_bs != null ? { monto_bs: item.monto_bs } : { cantidad: item.cantidad })
        })) : [],
        tasa_dolar: tasa,
        diferencia: difference,
        requestId: createRequestId()
      };
      abrirLiquidacion(pendingCorrection);
    } catch (error) {
      setMsg('devolucionMsg', error.message || 'No se pudo calcular la liquidación.', 'err');
    }
  }

  function abrirLiquidacion(operation) {
    const modal = document.getElementById('devSettlementModal');
    if (!modal) return;
    const due = operation.diferencia > 0.009;
    const refund = operation.diferencia < -0.009;
    const title = document.getElementById('devSettlementTitle');
    const description = document.getElementById('devSettlementDescription');
    const amountLabel = document.getElementById('devSettlementAmountLabel');
    const amountUsd = document.getElementById('devSettlementAmountUsd');
    const amountBs = document.getElementById('devSettlementAmountBs');
    const methodLabel = document.getElementById('devSettlementMethodLabel');
    const methodSelect = document.getElementById('devSettlementMethod');
    const methodWrap = document.getElementById('devSettlementMethodWrap');
    if (title) title.textContent = due ? 'Cobrar diferencia del cambio' : refund ? 'Confirmar reembolso' : 'Confirmar cambio sin diferencia';
    if (description) description.textContent = due
      ? 'El cliente debe pagar la diferencia antes de emitir la factura corregida.'
      : refund
        ? 'Confirma la forma en que se devolverá la diferencia al cliente.'
        : 'El valor del producto devuelto coincide con el de los productos nuevos.';
    if (amountLabel) amountLabel.textContent = due ? 'A cobrar' : refund ? 'A reembolsar' : 'Diferencia';
    if (amountUsd) amountUsd.textContent = fmtMoney(Math.abs(operation.diferencia));
    if (amountBs) amountBs.textContent = fmtBs(Math.abs(operation.diferencia) * operation.tasa_dolar);
    if (methodLabel) methodLabel.textContent = due ? 'Forma de pago del cliente' : 'Forma de reembolso';
    if (methodWrap) methodWrap.style.display = due || refund ? '' : 'none';
    if (methodSelect) {
      methodSelect.innerHTML = '<option value="" selected disabled>Selecciona una forma</option>' +
        FORMAS_REEMBOLSO.map((forma) => `<option value="${escapeHtml(forma)}">${escapeHtml(forma)}</option>`).join('');
    }
    setMsg('devSettlementMsg', '');
    modal.style.display = 'flex';
  }

  function cerrarLiquidacion() {
    const modal = document.getElementById('devSettlementModal');
    if (modal) modal.style.display = 'none';
  }

  async function confirmarCorreccion() {
    if (!pendingCorrection) return;
    const method = document.getElementById('devSettlementMethod')?.value || '';
    const difference = pendingCorrection.diferencia;
    if (Math.abs(difference) > 0.009 && !FORMAS_REEMBOLSO.includes(method)) {
      setMsg('devSettlementMsg', 'Selecciona la forma de pago o reembolso.', 'err');
      return;
    }
    const confirmButton = document.getElementById('devSettlementConfirm');
    if (confirmButton) confirmButton.disabled = true;
    setMsg('devSettlementMsg', 'Registrando la corrección de forma segura…');
    try {
      const body = {
        id_detalle: pendingCorrection.id_detalle,
        cantidad: pendingCorrection.cantidad,
        tipo_operacion: pendingCorrection.tipo_operacion,
        items_cambio: pendingCorrection.items_cambio,
        tasa_dolar: pendingCorrection.tasa_dolar,
        liquidacion: Math.abs(difference) > 0.009
          ? {
              forma_pago: method,
              moneda: /efectivo\s*\$/i.test(method) ? 'usd' : 'bs'
            }
          : null
      };
      const res = await devFetch('/api/devoluciones', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': pendingCorrection.requestId
        },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo registrar la factura corregida.');

      cerrarLiquidacion();
      pendingCorrection = null;
      articulosCambioPorDetalle.clear();
      const message = data.monto_por_cobrar > 0
        ? `Cambio registrado. Se cobraron ${fmtMoney(data.monto_por_cobrar)} (${Number(data.monto_por_cobrar_bs || 0).toLocaleString('es-VE')} Bs). Factura corregida #${data.id_venta_corregida}.`
        : data.monto_reembolsado > 0
          ? `Devolución registrada. Reembolso de ${fmtMoney(data.monto_reembolsado)} (${Number(data.monto_reembolsado_bs || 0).toLocaleString('es-VE')} Bs). Factura corregida #${data.id_venta_corregida}.`
          : `Operación registrada sin diferencia. Factura corregida #${data.id_venta_corregida}.`;
      setMsg('devolucionMsg', message, 'ok');
      if (Array.isArray(data.stock_updates) && typeof applyStockUpdates === 'function') {
        applyStockUpdates(data.stock_updates);
      }
      if (typeof loadProductosForCaja === 'function') loadProductosForCaja({ force: true }).catch(() => {});
      if (typeof window.cargarProductos === 'function') window.cargarProductos();
      if (window.MaxImpresora && typeof window.MaxImpresora.imprimirFacturaVenta === 'function') {
        const printResult = await window.MaxImpresora.imprimirFacturaVenta(data.factura);
        if (!printResult || !printResult.ok) {
          setMsg('devolucionMsg', `${message} No se pudo imprimir; puedes reimprimir la factura #${data.id_venta_corregida}.`, 'ok');
        }
      }
      const search = document.getElementById('devolucionNumeroVenta');
      if (search) search.value = String(data.id_venta_corregida);
      await buscarVentasCliente();
    } catch (error) {
      setMsg('devSettlementMsg', error.message || 'Error de conexión al registrar la corrección.', 'err');
    } finally {
      if (confirmButton) confirmButton.disabled = false;
    }
  }

  async function procesarDevolucion(idDetalle, cantidadMax) {
    const button = document.querySelector(`[data-dev-return="${Number(idDetalle)}"]`);
    const line = button && button.closest('.dev-line');
    if (!line) return;
    if (correctionFlowEnabled) return iniciarCorreccion(idDetalle, cantidadMax, line);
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
