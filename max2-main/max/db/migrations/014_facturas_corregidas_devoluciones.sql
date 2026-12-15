-- Ejecutar sobre la base de datos de MAX después de hacer un respaldo completo.
-- Conserva las facturas originales y enlaza cada corrección con la factura vigente.

ALTER TABLE `detalleventa`
  ADD COLUMN IF NOT EXISTS `id_detalle_origen` INT(11) DEFAULT NULL;

CREATE TABLE IF NOT EXISTS `ventas_correcciones` (
  `id_venta_anterior` INT(11) NOT NULL,
  `id_venta_corregida` INT(11) NOT NULL,
  `id_venta_raiz` INT(11) NOT NULL,
  `id_devolucion` INT(11) NOT NULL,
  `tipo_operacion` ENUM('DEVOLUCION','CAMBIO') NOT NULL,
  `request_id` CHAR(36) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `response_json` LONGTEXT DEFAULT NULL,
  `id_usuario` INT(11) DEFAULT NULL,
  `fecha_hora` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id_venta_anterior`),
  UNIQUE KEY `uq_ventas_correcciones_nueva` (`id_venta_corregida`),
  UNIQUE KEY `uq_ventas_correcciones_request` (`request_id`),
  KEY `idx_ventas_correcciones_raiz` (`id_venta_raiz`),
  KEY `idx_ventas_correcciones_devolucion` (`id_devolucion`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
