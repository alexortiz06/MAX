(function () {
  let currentFactura = null;

  function ensureFacturaPreview() {
    let modal = document.getElementById('licFacturaPreview');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'licFacturaPreview';
    modal.className = 'lic-factura-preview-modal';
    modal.innerHTML = `
      <section class="lic-factura-preview" role="dialog" aria-modal="true" aria-labelledby="licFacturaPreviewTitle">
        <header class="lic-factura-preview-head">
          <div>
            <p>Vista previa</p>
            <h2 id="licFacturaPreviewTitle">Factura</h2>
          </div>
          <button type="button" class="lic-factura-preview-close" aria-label="Cerrar vista previa">&times;</button>
        </header>
        <div class="lic-factura-preview-paper">
          <iframe title="Vista previa de la factura" sandbox="allow-same-origin"></iframe>
        </div>
        <p class="lic-factura-preview-message" role="status" aria-live="polite"></p>
        <footer class="lic-factura-preview-actions">
          <button type="button" class="btn secondary lic-factura-preview-cancel">Cerrar</button>
          <button type="button" class="btn primary lic-factura-preview-print">Imprimir factura</button>
        </footer>
      </section>`;
    document.body.appendChild(modal);

    const close = () => {
      modal.style.display = 'none';
      currentFactura = null;
    };
    modal.addEventListener('click', event => {
      if (event.target === modal || event.target.closest('.lic-factura-preview-close, .lic-factura-preview-cancel')) close();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && modal.style.display === 'flex') close();
    });
    modal.querySelector('.lic-factura-preview-print').addEventListener('click', imprimirFactura);
    return modal;
  }

  function mostrarFactura(factura) {
    const printer = window.MaxImpresora;
    if (!printer || typeof printer.buildFacturaHtml !== 'function') {
      throw new Error('El módulo de facturas no está disponible. Recarga la página e inténtalo de nuevo.');
    }

    const modal = ensureFacturaPreview();
    const frame = modal.querySelector('iframe');
    const title = modal.querySelector('#licFacturaPreviewTitle');
    const message = modal.querySelector('.lic-factura-preview-message');
    const layout = typeof printer.paperLayout === 'function' ? printer.paperLayout() : null;
    const paperWidth = Number(layout && layout.mm) || 80;

    currentFactura = factura;
    title.textContent = `Factura POS-${factura.id_venta || '—'}`;
    frame.style.width = `${Math.ceil(paperWidth * 96 / 25.4) + 24}px`;
    frame.srcdoc = printer.buildFacturaHtml(factura);
    message.textContent = '';
    modal.style.display = 'flex';
    modal.querySelector('.lic-factura-preview-print').focus();
  }

  function permiteVistaPreviaFactura() {
    return typeof window.maxSetupFeatureEnabled !== 'function'
      || window.maxSetupFeatureEnabled('invoiceHistoryPreview');
  }

  async function imprimirFactura(event) {
    const button = event.currentTarget;
    const message = document.querySelector('#licFacturaPreview .lic-factura-preview-message');
    const printer = window.MaxImpresora;
    if (!currentFactura || !printer || typeof printer.imprimirFacturaHistorial !== 'function') {
      if (message) message.textContent = 'No se pudo preparar la factura para imprimir.';
      return;
    }

    button.disabled = true;
    button.textContent = 'Preparando impresión…';
    if (message) message.textContent = '';
    try {
      const result = await printer.imprimirFacturaHistorial(currentFactura);
      if (!result || !result.ok) {
        throw new Error((result && (result.mensaje || result.error)) || 'La impresora no pudo completar la copia.');
      }
      if (message) message.textContent = 'Factura enviada a impresión.';
    } catch (error) {
      console.error('Error imprimiendo factura desde historial:', error);
      if (message) message.textContent = error.message || 'No se pudo imprimir la factura.';
    } finally {
      button.disabled = false;
      button.textContent = 'Imprimir factura';
    }
  }

  document.addEventListener('click', async event => {
    const target = event.target;
    const button = target instanceof Element
      ? target.closest('.lic-hist-view-btn, .lic-hist-print-btn')
      : null;
    if (!button) return;

    const idVenta = Number(button.dataset.ventaId);
    if (!Number.isSafeInteger(idVenta) || idVenta <= 0) return;
    const imprimirDirectamente = button.classList.contains('lic-hist-print-btn') || !permiteVistaPreviaFactura();
    const printer = window.MaxImpresora;
    if (!printer || (imprimirDirectamente
      ? typeof printer.imprimirFacturaHistorial !== 'function'
      : typeof printer.buildFacturaHtml !== 'function')) {
      alert('El módulo de impresión no está disponible. Recarga la página e inténtalo de nuevo.');
      return;
    }

    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Cargando…';
    try {
      const res = await fetch(`/api/licencias/ventas/${encodeURIComponent(idVenta)}/factura`, {
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok || !data.factura) {
        throw new Error(data.error || `No se pudo cargar la factura (${res.status})`);
      }
      if (imprimirDirectamente) {
        const resultado = await printer.imprimirFacturaHistorial(data.factura);
        if (!resultado || !resultado.ok) {
          throw new Error((resultado && (resultado.mensaje || resultado.error)) || 'No se pudo imprimir la factura.');
        }
        if (typeof maxToast === 'function') maxToast('Factura enviada a impresión.', 'ok');
        else alert('Factura enviada a impresión.');
      } else {
        mostrarFactura(data.factura);
      }
    } catch (error) {
      console.error(imprimirDirectamente ? 'Error imprimiendo factura desde historial:' : 'Error cargando factura para vista previa:', error);
      alert(error.message || 'No se pudo cargar la factura');
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
})();
