-- Exportar un respaldo completo y detener todas las cajas/servidor antes de importar.
-- Ejecutar con la base usada por MAX seleccionada.
-- En productos se registra el stock total; inventario conserva el desglose por talla.
-- Conserva el stock existente como saldo inicial y registra cambios futuros.

CREATE TABLE IF NOT EXISTS `caja_venta_solicitudes` (
  `request_id` CHAR(36) NOT NULL,
  `request_hash` CHAR(64) NOT NULL,
  `id_venta` INT(11) DEFAULT NULL,
  `response_json` LONGTEXT DEFAULT NULL,
  `fecha_hora` DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`request_id`),
  KEY `idx_caja_venta_solicitudes_fecha` (`fecha_hora`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `inventario_movimientos` (
  `id_movimiento` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `id_producto` INT(11) NOT NULL,
  `id_talla` INT(11) DEFAULT NULL,
  `tabla_stock` ENUM('productos','inventario') NOT NULL,
  `tipo_movimiento` VARCHAR(40) NOT NULL,
  `cantidad` DECIMAL(12,6) NOT NULL,
  `saldo_anterior` DECIMAL(12,6) NOT NULL,
  `saldo_nuevo` DECIMAL(12,6) NOT NULL,
  `referencia_id` VARCHAR(64) DEFAULT NULL,
  `id_usuario` INT(11) DEFAULT NULL,
  `id_caja` INT(11) DEFAULT NULL,
  `motivo` VARCHAR(255) DEFAULT NULL,
  `clave_evento` VARCHAR(180) DEFAULT NULL,
  `usuario_bd` VARCHAR(128) NOT NULL,
  `conexion_id` BIGINT UNSIGNED NOT NULL,
  `fecha_hora` DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id_movimiento`),
  KEY `idx_inventario_movimientos_clave` (`clave_evento`),
  KEY `idx_inventario_movimientos_producto_fecha` (`id_producto`, `fecha_hora`),
  KEY `idx_inventario_movimientos_referencia` (`tabla_stock`, `referencia_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `ventas_archivadas` (
  `id_venta` INT(11) NOT NULL,
  `datos_json` LONGTEXT NOT NULL,
  `id_usuario_anula` INT(11) DEFAULT NULL,
  `motivo` VARCHAR(255) NOT NULL,
  `fecha_archivo` DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id_venta`),
  KEY `idx_ventas_archivadas_fecha` (`fecha_archivo`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO `inventario_movimientos`
  (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
   `saldo_anterior`, `saldo_nuevo`, `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
SELECT p.`id_producto`, NULL, 'productos', 'SALDO_INICIAL', p.`inventario`,
       0, p.`inventario`, 'Saldo conservado al instalar auditoria',
       CONCAT('BASELINE:PRODUCTO:', p.`id_producto`), CURRENT_USER(), CONNECTION_ID()
FROM `productos` p
WHERE NOT EXISTS (
  SELECT 1 FROM `inventario_movimientos` m
  WHERE m.`clave_evento` = CONCAT('BASELINE:PRODUCTO:', p.`id_producto`)
);

INSERT IGNORE INTO `inventario_movimientos`
  (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
   `saldo_anterior`, `saldo_nuevo`, `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
SELECT i.`id_producto`, i.`id_talla`, 'inventario', 'SALDO_INICIAL', i.`cantidad`,
       0, i.`cantidad`, 'Saldo conservado al instalar auditoria',
       CONCAT('BASELINE:TALLA:', i.`id_producto`, ':', i.`id_talla`),
       CURRENT_USER(), CONNECTION_ID()
FROM `inventario` i
WHERE NOT EXISTS (
  SELECT 1 FROM `inventario_movimientos` m
  WHERE m.`clave_evento` = CONCAT('BASELINE:TALLA:', i.`id_producto`, ':', i.`id_talla`)
);

DROP TRIGGER IF EXISTS `max_audit_productos_ai`;
DROP TRIGGER IF EXISTS `max_audit_productos_au`;
DROP TRIGGER IF EXISTS `max_audit_productos_ad`;
DROP TRIGGER IF EXISTS `max_audit_inventario_ai`;
DROP TRIGGER IF EXISTS `max_audit_inventario_au`;
DROP TRIGGER IF EXISTS `max_audit_inventario_ad`;

DELIMITER $$

CREATE TRIGGER `max_audit_productos_ai`
AFTER INSERT ON `productos`
FOR EACH ROW
BEGIN
  INSERT INTO `inventario_movimientos`
    (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
     `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
     `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
  VALUES
    (NEW.`id_producto`, NULL, 'productos',
     COALESCE(NULLIF(@max_inv_tipo, ''), 'ALTA_PRODUCTO'),
     NEW.`inventario`, 0, NEW.`inventario`,
     NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
     NULLIF(@max_inv_motivo, ''),
     CASE WHEN NULLIF(@max_inv_clave, '') IS NULL THEN NULL
          ELSE CONCAT(@max_inv_clave, ':productos:', NEW.`id_producto`, ':0') END,
     CURRENT_USER(), CONNECTION_ID());
END$$

CREATE TRIGGER `max_audit_productos_au`
AFTER UPDATE ON `productos`
FOR EACH ROW
BEGIN
  IF NOT (OLD.`inventario` <=> NEW.`inventario`) THEN
    INSERT INTO `inventario_movimientos`
      (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
       `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
       `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
    VALUES
      (NEW.`id_producto`, NULL, 'productos',
       COALESCE(NULLIF(@max_inv_tipo, ''), 'CAMBIO_DIRECTO'),
       NEW.`inventario` - OLD.`inventario`, OLD.`inventario`, NEW.`inventario`,
       NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
       NULLIF(@max_inv_motivo, ''),
       CASE WHEN NULLIF(@max_inv_clave, '') IS NULL THEN NULL
            ELSE CONCAT(@max_inv_clave, ':productos:', NEW.`id_producto`, ':0') END,
       CURRENT_USER(), CONNECTION_ID());
  END IF;
END$$

CREATE TRIGGER `max_audit_productos_ad`
AFTER DELETE ON `productos`
FOR EACH ROW
BEGIN
  INSERT INTO `inventario_movimientos`
    (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
     `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
     `motivo`, `usuario_bd`, `conexion_id`)
  VALUES
    (OLD.`id_producto`, NULL, 'productos',
     COALESCE(NULLIF(@max_inv_tipo, ''), 'ELIMINACION_PRODUCTO'),
     0 - OLD.`inventario`, OLD.`inventario`, 0,
     NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
     NULLIF(@max_inv_motivo, ''), CURRENT_USER(), CONNECTION_ID());
END$$

CREATE TRIGGER `max_audit_inventario_ai`
AFTER INSERT ON `inventario`
FOR EACH ROW
BEGIN
  INSERT INTO `inventario_movimientos`
    (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
     `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
     `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
  VALUES
    (NEW.`id_producto`, NEW.`id_talla`, 'inventario',
     COALESCE(NULLIF(@max_inv_tipo, ''), 'ALTA_TALLA'),
     NEW.`cantidad`, 0, NEW.`cantidad`,
     NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
     NULLIF(@max_inv_motivo, ''),
     CASE WHEN NULLIF(@max_inv_clave, '') IS NULL THEN NULL
          ELSE CONCAT(@max_inv_clave, ':inventario:', NEW.`id_producto`, ':', NEW.`id_talla`) END,
     CURRENT_USER(), CONNECTION_ID());
END$$

CREATE TRIGGER `max_audit_inventario_au`
AFTER UPDATE ON `inventario`
FOR EACH ROW
BEGIN
  IF NOT (OLD.`cantidad` <=> NEW.`cantidad`) THEN
    INSERT INTO `inventario_movimientos`
      (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
       `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
       `motivo`, `clave_evento`, `usuario_bd`, `conexion_id`)
    VALUES
      (NEW.`id_producto`, NEW.`id_talla`, 'inventario',
       COALESCE(NULLIF(@max_inv_tipo, ''), 'CAMBIO_DIRECTO'),
       NEW.`cantidad` - OLD.`cantidad`, OLD.`cantidad`, NEW.`cantidad`,
       NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
       NULLIF(@max_inv_motivo, ''),
       CASE WHEN NULLIF(@max_inv_clave, '') IS NULL THEN NULL
            ELSE CONCAT(@max_inv_clave, ':inventario:', NEW.`id_producto`, ':', NEW.`id_talla`) END,
       CURRENT_USER(), CONNECTION_ID());
  END IF;
END$$

CREATE TRIGGER `max_audit_inventario_ad`
AFTER DELETE ON `inventario`
FOR EACH ROW
BEGIN
  INSERT INTO `inventario_movimientos`
    (`id_producto`, `id_talla`, `tabla_stock`, `tipo_movimiento`, `cantidad`,
     `saldo_anterior`, `saldo_nuevo`, `referencia_id`, `id_usuario`, `id_caja`,
     `motivo`, `usuario_bd`, `conexion_id`)
  VALUES
    (OLD.`id_producto`, OLD.`id_talla`, 'inventario',
     COALESCE(NULLIF(@max_inv_tipo, ''), 'ELIMINACION_TALLA'),
     0 - OLD.`cantidad`, OLD.`cantidad`, 0,
     NULLIF(@max_inv_referencia, ''), @max_inv_usuario, @max_inv_caja,
     NULLIF(@max_inv_motivo, ''), CURRENT_USER(), CONNECTION_ID());
END$$

DELIMITER ;
