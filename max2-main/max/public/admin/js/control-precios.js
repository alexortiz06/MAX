(function () {
  if (typeof window.maxSetupFeatureEnabled === 'function' &&
      !window.maxSetupFeatureEnabled('priceControl')) return;

  const state = {
    categorias: [],
    productos: [],
    categoriaSeleccionada: null,
    tasa: 0,
    stream: null,
    initialized: false
  };

  const numberFormat = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const integerFormat = new Intl.NumberFormat('es-VE', {
    maximumFractionDigits: 0
  });

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));
  }

  function normalizeSearchText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('es-VE');
  }

  function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function roundBs(value) {
    return Math.round(Number(value));
  }

  function usd(value) {
    return `$${numberFormat.format(Number(value) || 0)}`;
  }

  function bolivares(value) {
    return `Bs. ${integerFormat.format(roundBs(value))}`;
  }

  function setStatus(message, type) {
    const element = document.getElementById('controlPreciosEstado');
    if (!element) return;
    element.textContent = message || '';
    element.className = `price-control-status${type ? ` is-${type}` : ''}`;
  }

  function setRate(rate) {
    if (!Number.isFinite(rate) || rate <= 0) return false;
    state.tasa = rate;
    const element = document.getElementById('controlPreciosTasa');
    if (element) element.textContent = `Tasa vigente del sistema: Bs. ${numberFormat.format(rate)} por USD`;
    const row = document.querySelector('#controlPreciosTabla .price-control-row');
    if (row) renderVisibleRows();
    return true;
  }

  async function loadRate() {
    const response = await fetch('/api/tasa-bcv', { credentials: 'include' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'No se pudo consultar la tasa vigente.');
    const rate = Number(payload.tasa || payload.valor || (payload.current && payload.current.price));
    if (!setRate(rate)) throw new Error('El sistema no devolvió una tasa válida.');
  }

  function ensureRateStream() {
    if (state.stream || typeof EventSource !== 'function') return;
    state.stream = new EventSource('/api/tasa-bcv/stream');
    state.stream.addEventListener('tasa', (event) => {
      try {
        const payload = JSON.parse(event.data);
        const rate = Number(payload.tasa || payload.valor || (payload.current && payload.current.price));
        if (setRate(rate)) return;
        throw new Error('El sistema envió una tasa inválida.');
      } catch (error) {
        setStatus(error.message || 'No se pudo actualizar la tasa recibida.', 'error');
      }
    });
    state.stream.addEventListener('error', () => {
      const element = document.getElementById('controlPreciosTasa');
      if (element && state.tasa > 0) {
        element.textContent = `Tasa vigente: Bs. ${numberFormat.format(state.tasa)} por USD (reconectando…)`;
      }
    });
  }

  function colorForCategory(index) {
    return `hsl(${Math.round((index * 137.508 + 18) % 360)} 72% 48%)`;
  }

  function productForRow(row) {
    const id = Number(row && row.dataset.productId);
    return state.productos.find((product) => Number(product.id_producto) === id);
  }

  function renderRow(row) {
    const product = productForRow(row);
    if (!product) return;

    const costInput = row.querySelector('[data-edit-field="precio_costo"]');
    const profitInput = row.querySelector('[data-edit-field="porcentaje_ganancia"]');
    const costText = costInput.value.trim();
    const profitText = profitInput.value.trim();
    const hasCost = costText !== '' && Number.isFinite(Number(costText)) && Number(costText) >= 0;
    const hasProfit = profitText !== '' && Number.isFinite(Number(profitText)) && Number(profitText) >= 0;
    const cost = hasCost ? Number(costText) : null;
    const profitPct = hasProfit ? Number(profitText) : null;
    const currentPrice = Number(product.precio_venta) || 0;
    const salePrice = hasCost && hasProfit
      ? roundMoney(cost * (1 + profitPct / 100))
      : currentPrice;
    const profit = hasCost ? roundMoney(salePrice - cost) : null;

    row.querySelector('[data-output="precio_venta"]').textContent = usd(salePrice);
    row.querySelector('[data-output="precio_costo_bs"]').textContent =
      hasCost && state.tasa > 0 ? bolivares(cost * state.tasa) : '—';
    row.querySelector('[data-output="precio_venta_bs"]').textContent =
      state.tasa > 0 ? bolivares(salePrice * state.tasa) : '—';
    row.querySelector('[data-output="ganancia_usd"]').textContent =
      profit == null ? '—' : usd(profit);
    row.querySelector('[data-output="ganancia_bs"]').textContent =
      profit == null || state.tasa <= 0 ? '—' : bolivares(profit * state.tasa);
  }

  function renderVisibleRows() {
    document.querySelectorAll('#controlPreciosTabla .price-control-row').forEach(renderRow);
  }

  function renderTabs() {
    const container = document.getElementById('controlPreciosCategorias');
    if (!container) return;
    container.innerHTML = state.categorias.map((category, index) => {
      const id = Number(category.id_categoria);
      const active = id === Number(state.categoriaSeleccionada);
      const color = colorForCategory(index);
      return `<button type="button" class="price-control-tab${active ? ' active' : ''}"
        role="tab" aria-selected="${active}" aria-controls="priceCategoryTable"
        tabindex="${active ? '0' : '-1'}" data-category-id="${id}"
        style="--category-color:${color}">${escapeHtml(category.nombre)}</button>`;
    }).join('');
  }

  function renderTable() {
    const container = document.getElementById('controlPreciosTabla');
    if (!container) return;
    const searchInput = document.getElementById('controlPreciosBuscar');
    const searchText = normalizeSearchText(searchInput && searchInput.value.trim());
    const isSearching = searchText.length > 0;
    const categoryIndex = state.categorias.findIndex(
      (category) => Number(category.id_categoria) === Number(state.categoriaSeleccionada)
    );
    const category = state.categorias[categoryIndex];
    if (!category && !isSearching) {
      container.innerHTML = '<div class="admin-card">No hay categorías registradas.</div>';
      return;
    }

    const color = colorForCategory(Math.max(categoryIndex, 0));
    const categoryProducts = category
      ? state.productos.filter((product) => Number(product.id_categoria) === Number(category.id_categoria))
      : [];
    const products = isSearching
      ? state.productos.filter((product) =>
        [product.nombre, product.marca].some((value) => normalizeSearchText(value).includes(searchText))
      )
      : categoryProducts;
    const tableTitle = isSearching
      ? `Resultados para “${searchInput.value.trim()}”`
      : category.nombre;
    const rows = products.map((product) => {
      const name = escapeHtml(product.nombre);
      const brand = String(product.marca || '').trim();
      const cost = product.precio_costo == null ? '' : Number(product.precio_costo).toFixed(2);
      const profitPct = product.porcentaje_ganancia == null ? '' : Number(product.porcentaje_ganancia);
      return `<tr class="price-control-row" data-product-id="${Number(product.id_producto)}">
        <td class="price-control-product"><strong>${name}</strong>${brand ? `<small>${escapeHtml(brand)}</small>` : ''}</td>
        <td><input class="input price-control-input" data-edit-field="precio_costo" type="number" min="0" step="0.01" value="${cost}" aria-label="Costo inicial de ${name}"></td>
        <td><input class="input price-control-input" data-edit-field="porcentaje_ganancia" type="number" min="0" max="9999.999" step="0.01" value="${profitPct === '' ? '' : escapeHtml(profitPct)}" aria-label="Porcentaje de ganancia de ${name}"></td>
        <td><output data-output="precio_venta"></output></td>
        <td><output data-output="precio_costo_bs"></output></td>
        <td><output data-output="precio_venta_bs"></output></td>
        <td><output data-output="ganancia_usd"></output></td>
        <td><output data-output="ganancia_bs"></output></td>
      </tr>`;
    }).join('');

    container.innerHTML = `<section id="priceCategoryTable" class="price-control-table-card" style="--category-color:${color}" role="tabpanel">
      <div class="price-control-category-head"><h4>${escapeHtml(tableTitle)}</h4><span>${products.length} producto(s)</span></div>
      <div class="price-control-table-wrap">
        <table class="price-control-table">
          <thead><tr>
            <th>Producto</th><th>Costo Inicial ($)</th><th>% Ganancias</th><th>Costo Venta ($)</th>
            <th>Costo Inicial en Bolívares</th><th>Costo Venta en Bolívares</th><th>Ganancias $</th><th>Ganancias Bolívares</th>
          </tr></thead>
          <tbody>${rows || `<tr><td class="price-control-empty" colspan="8">${isSearching ? 'No se encontraron productos con esa búsqueda.' : 'Esta categoría no tiene productos.'}</td></tr>`}</tbody>
        </table>
      </div>
    </section>`;
    renderVisibleRows();
  }

  function render() {
    renderTabs();
    renderTable();
  }

  async function saveRow(row) {
    if (row.dataset.saving === '1') return;
    const product = productForRow(row);
    const costInput = row.querySelector('[data-edit-field="precio_costo"]');
    const profitInput = row.querySelector('[data-edit-field="porcentaje_ganancia"]');
    const costText = costInput.value.trim();
    const profitText = profitInput.value.trim();
    if (costText === '' || profitText === '') {
      setStatus('Completa el costo inicial y el porcentaje para guardar este producto.', 'warning');
      return;
    }
    const cost = Number(costText);
    const profitPct = Number(profitText);
    if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(profitPct) || profitPct < 0 || profitPct > 9999.999) {
      setStatus('El costo y el porcentaje deben ser valores válidos.', 'error');
      return;
    }
    if (product.precio_costo != null && product.porcentaje_ganancia != null &&
        Number(product.precio_costo) === cost && Number(product.porcentaje_ganancia) === profitPct) return;

    row.dataset.saving = '1';
    costInput.disabled = true;
    profitInput.disabled = true;
    setStatus(`Guardando ${product.nombre}…`);
    try {
      const response = await fetch(`/api/control-precios/${encodeURIComponent(product.id_producto)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ precio_costo: cost, porcentaje_ganancia: profitPct })
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok || !payload.producto) {
        throw new Error(payload.error || 'No se pudo guardar el producto.');
      }
      Object.assign(product, payload.producto);
      costInput.value = Number(product.precio_costo).toFixed(2);
      profitInput.value = String(product.porcentaje_ganancia);
      renderRow(row);
      setStatus(`${product.nombre}: precio de venta actualizado a ${usd(product.precio_venta)}.`, 'success');
    } catch (error) {
      setStatus(error.message || 'No se pudo guardar el precio del producto.', 'error');
    } finally {
      row.dataset.saving = '0';
      costInput.disabled = false;
      profitInput.disabled = false;
    }
  }

  async function load() {
    setStatus('Cargando productos y categorías…');
    try {
      const response = await fetch('/api/control-precios', { credentials: 'include' });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'No se pudo cargar el control de precios.');
      }
      state.categorias = Array.isArray(payload.categorias) ? payload.categorias : [];
      state.productos = Array.isArray(payload.productos) ? payload.productos : [];
      if (!state.categorias.some((category) => Number(category.id_categoria) === Number(state.categoriaSeleccionada))) {
        state.categoriaSeleccionada = state.categorias.length ? Number(state.categorias[0].id_categoria) : null;
      }
      render();
      setStatus('');
      try {
        await loadRate();
      } catch (error) {
        const rateElement = document.getElementById('controlPreciosTasa');
        if (rateElement) rateElement.textContent = error.message || 'No se pudo cargar la tasa.';
      }
    } catch (error) {
      setStatus(error.message || 'No se pudo cargar el control de precios.', 'error');
    }
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;
    const categories = document.getElementById('controlPreciosCategorias');
    const table = document.getElementById('controlPreciosTabla');
    const search = document.getElementById('controlPreciosBuscar');
    categories?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-category-id]');
      if (!button) return;
      state.categoriaSeleccionada = Number(button.dataset.categoryId);
      render();
    });
    search?.addEventListener('input', renderTable);
    table?.addEventListener('input', (event) => {
      const row = event.target.closest('.price-control-row');
      if (row) renderRow(row);
    });
    table?.addEventListener('change', (event) => {
      const row = event.target.closest('.price-control-row');
      if (row && event.target.matches('[data-edit-field]')) saveRow(row);
    });
    ensureRateStream();
  }

  window.cargarControlPreciosAdmin = function () {
    init();
    return load();
  };
})();
