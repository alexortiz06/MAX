-- Control de costo inicial y porcentaje de ganancia por producto.
-- Ejecutar sobre la base MAX para actualizar instalaciones existentes.
USE `MAX`;

ALTER TABLE `productos`
  ADD COLUMN IF NOT EXISTS `precio_costo` DECIMAL(10,2) NULL DEFAULT NULL AFTER `descripcion`,
  ADD COLUMN IF NOT EXISTS `porcentaje_ganancia` DECIMAL(7,3) NULL DEFAULT NULL AFTER `precio_costo`;
